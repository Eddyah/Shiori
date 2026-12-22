import { execSync } from 'node:child_process'
import { defineConfig, type Plugin } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { thirdPartyNotices } from './scripts/third-party-notices.ts'

// App version: commit and build date, shown in the panel.
const sha = (process.env.GITHUB_SHA ?? execSync('git rev-parse HEAD').toString()).trim().slice(0, 7)
// Commit date, not build date: a build of the other branch on the same site
// must not change this app's version (which would reload it for nothing).
const date = new Date(execSync('git log -1 --format=%cI').toString().trim()).toISOString().slice(0, 16).replace('T', ' ')
const version = `${sha} (${date} UTC)`

// ONNX Runtime (WebGPU) keeps freed buffers to reuse them, up to
// 22 buffers of 32 MB and 6 of 160 MB: over a GB can stay taken between two
// reads, and iOS closes the page when a photo asks for more. We keep
// at most 2 buffers of each size from 16 MB.
//
// That per-size cap was not enough (crash of 2026-12-20 after about
// ten photos and frozen images): each image size fills
// other slots, up to 1.5 GB kept in total. So we also cap the
// TOTAL kept (GPU_CACHE_BUDGET): beyond it, a freed buffer is destroyed.
// Counter: globalThis.__ortFree (bytes kept), read by the OCR worker.
const BIG_BUFFER = 16 * 1024 * 1024
const GPU_CACHE_BUDGET = 128 * 1024 * 1024
function capGpuBufferCache(): Plugin {
  const table = /new Map\(\[\[64,\s*250\][^)]*\]\)/
  const F = 'globalThis.__ortFree'
  // Freed buffer: kept only if there is room left in the budget.
  const keep = /(\w+)===void 0\|\|(\w+)\.length>=\1\?(\w+)\.destroy\(\):\2\.push\(\3\)/g
  // Buffer taken back from the pool (two spellings depending on the minified version).
  const reuseA = /(\w+)\.length>0\?(\w+)=\1\.pop\(\):/g
  const reuseB = /(\w+)&&\1\.length>0\?\1\.pop\(\):/g
  const dispose = /dispose\(\)\{this\.freeBuffers\.forEach/g
  return {
    name: 'cap-gpu-buffer-cache',
    transform(code, id) {
      if (!id.includes('onnxruntime-web') || !table.test(code)) return null
      let out = code.replace(table, (m) =>
        m.replace(/\[(\d+),\s*(\d+)\]/g, (pair, size, count) => (Number(size) >= BIG_BUFFER ? `[${size}, ${Math.min(2, Number(count))}]` : pair)),
      )
      const count = (re: RegExp) => (out.match(re) ?? []).length
      const n = { keep: count(keep), reuse: count(reuseA) + count(reuseB), dispose: count(dispose) }
      // Different ONNX Runtime version: refuse to build rather than let memory leak.
      if (n.keep !== 2 || n.reuse < 1 || n.dispose !== 1) throw new Error(`cap-gpu-buffer-cache: patterns not found in ${id} (${JSON.stringify(n)})`)
      out = out
        .replace(keep, `$1===void 0||$2.length>=$1||(${F}||0)+$3.size>${GPU_CACHE_BUDGET}?$3.destroy():($2.push($3),${F}=(${F}||0)+$3.size)`)
        .replace(reuseA, `$1.length>0?($2=$1.pop(),${F}-=$2.size,$2):`)
        .replace(reuseB, `$1&&$1.length>0?(globalThis.__ortTmp=$1.pop(),${F}-=globalThis.__ortTmp.size,globalThis.__ortTmp):`)
        .replace(dispose, `dispose(){${F}=0;this.freeBuffers.forEach`)
      return { code: out, map: null }
    },
  }
}

// Line recognition (ppu-paddle-ocr): lines are read in batches of 6,
// at the width of the longest in the batch (an A4 page line scaled to 48 px
// high is over 2,000 px wide). On a dense page (61 lines),
// the compute memory of such a batch made the iPhone close the page
// (2026-12-20). Two changes:
// - a batch is at most LOT_WIDTH pixels wide in total (lines × width):
//   long lines are read alone, short ones by 4 at most;
// - the batch width is rounded to a fixed size (+12.5 % at most): ONNX
//   Runtime WebGPU keeps shaders and buffers per shape; with arbitrary
//   widths, each read added more.
// The added margin repeats the edge of the line (as the library already does
// within a batch) and decoding ignores it.
const LOT_WIDTH = 2560
function boundRecognitionBatches(): Plugin {
  const loop = 'for(let start=0;start<order.length;start+=batchSize){let chunk=order.slice(start,start+batchSize);'
  const width = 'let maxWidth=Math.max(...chunk.map((i)=>prepped[i]?.tensorWidth??1));'
  return {
    name: 'bound-recognition-batches',
    transform(code, id) {
      if (!id.includes('ppu-paddle-ocr')) return null
      // Build: batched.js file; development: library bundled by Vite.
      if (!code.includes(loop) || !code.includes(width)) {
        if (id.includes('batched')) throw new Error(`bound-recognition-batches: patterns not found in ${id}`)
        return null
      }
      const bucket = 'const __bucket=(w)=>{let b=64;while(b<w)b+=Math.max(16,2**Math.floor(Math.log2(b))/8);return b};'
      const newLoop =
        bucket +
        'for(let start=0,size=1;start<order.length;start+=size){size=1;' +
        `while(start+size<order.length&&size<batchSize&&(size+1)*__bucket(prepped[order[start+size]]?.tensorWidth??1)<=${LOT_WIDTH})size++;` +
        'let chunk=order.slice(start,start+size);'
      const newWidth =
        'let maxWidth=__bucket(Math.max(...chunk.map((i)=>prepped[i]?.tensorWidth??1)));globalThis.__recShapes?.add(chunk.length+"x"+maxWidth);'
      return { code: code.replace(loop, newLoop).replace(width, newWidth), map: null }
    },
  }
}

// Correcting a misread character (« Correction v2 », 2026-12-22): the app offers
// the signs the recogniser hesitated on. ppu-paddle-ocr only keeps the most
// likely class at each step; for each character it emits, this keeps the
// RUNNERS_UP next Japanese signs of the same step, most likely first. The
// worker collects them in globalThis.__hesitations (one entry per line read:
// its text and confidence, its characters and the runners-up of each), so
// that nothing changes in what the library returns.
const RUNNERS_UP = 16
function keepRunnersUp(): Plugin {
  const start = 'let positions=[];for(let t=0;t<sequenceLength;t++){'
  const emit = 'emitted.push(char);confidenceSum+=maxProb;confidenceCount++;positions.push((t+0.5)/sequenceLength)}}lastCharIndex=maxIndex}'
  const end = 'return{text:emitted.join(""),confidence,positions}'
  const helper =
    'const __SIGN=/^[\\u3001-\\u3002\\u3005-\\u301c\\u3041-\\u30ff\\u3400-\\u9fff\\uf900-\\ufaff\\uff01\\uff1f]$/;' +
    'const __runnersUp=(p,base,n,dict,best)=>{let top=[],min=0;for(let c=1;c<n;c++){let v=p[base+c];if(v<=min||c===best||!__SIGN.test(dict[c]??""))continue;' +
    `let i=top.length;while(i>0&&top[i-1][0]<v)i--;top.splice(i,0,[v,dict[c]]);if(top.length>${RUNNERS_UP})top.pop();if(top.length===${RUNNERS_UP})min=top[${RUNNERS_UP - 1}][0]}` +
    'return top.map((x)=>x[1]).join("")};'
  return {
    name: 'keep-runners-up',
    transform(code, id) {
      if (!id.includes('ppu-paddle-ocr')) return null
      const parts = [start, emit, end].map((s) => code.split(s).length - 1)
      // Build: ctc.js file; development: library bundled by Vite.
      if (parts.some((n) => n !== 1)) {
        if (/recognition.ctc\.js/.test(id)) throw new Error(`keep-runners-up: patterns not found in ${id} (${parts})`)
        return null
      }
      return {
        code:
          helper +
          code
            .replace(start, () => `let __others=new Map;${start}`)
            .replace(emit, () => emit.replace('}}lastCharIndex', ';if(globalThis.__hesitations)__others.set((t+0.5)/sequenceLength,__runnersUp(logits,base,numClasses,charDict,maxIndex))}}lastCharIndex'))
            .replace(end, () => `globalThis.__hesitations?.push({text:emitted.join(""),confidence,chars:emitted,others:positions.map((p)=>__others.get(p)??"")});${end}`),
        map: null,
      }
    },
  }
}

const notices = thirdPartyNotices()

// Content Security Policy (security review), as a meta tag: GitHub Pages
// cannot send headers. Only the app's own files run and load; WebAssembly is
// allowed (ONNX Runtime); styles inline (Svelte sets style attributes);
// images, video and fetches also from data: and blob: (history images,
// export, camera). Added to the build only: the dev server needs its own
// scripts and websocket. Workers get no policy from a meta tag. Pages
// that break it are logged in the journal (main.ts).
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob: mediastream:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ')

// Relative paths: the site works whatever the URL (GitHub Pages or local).
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version) },
  worker: { format: 'es', plugins: () => [capGpuBufferCache(), boundRecognitionBatches(), keepRunnersUp(), notices.worker()] },
  build: { target: 'es2022' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  plugins: [
    svelte(),
    capGpuBufferCache(),
    boundRecognitionBatches(),
    keepRunnersUp(),
    notices.main,
    {
      name: 'content-security-policy',
      apply: 'build',
      transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
    },
    {
      // version.json lets the app see that a new version is live.
      name: 'version-file',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) })
      },
    },
  ],
})
