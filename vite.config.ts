import { execSync } from 'node:child_process'
import { defineConfig, type Plugin } from 'vite'

// Version de l'app : commit et date du build, affichée dans le panneau.
const sha = (process.env.GITHUB_SHA ?? execSync('git rev-parse HEAD').toString()).trim().slice(0, 7)
const date = new Date().toISOString().slice(0, 16).replace('T', ' ')
const version = `${sha} (${date} UTC)`

// ONNX Runtime (WebGPU) garde les tampons libérés pour les réutiliser, jusqu'à
// 22 tampons de 32 Mo et 6 de 160 Mo : plus d'un Go peut rester pris entre deux
// lectures, et iOS ferme la page quand une photo en demande encore. On garde
// au plus 2 tampons de chaque taille à partir de 16 Mo.
//
// Ce plafond par taille ne suffisait pas (plantage du 2026-12-20 après une
// dizaine de photos et d'images figées) : chaque taille d'image remplit
// d'autres cases, jusqu'à 1,5 Go gardés au total. On plafonne donc aussi le
// TOTAL gardé (GPU_CACHE_BUDGET) : au-delà, un tampon libéré est détruit.
// Compteur : globalThis.__ortFree (octets gardés), lu par le worker OCR.
const BIG_BUFFER = 16 * 1024 * 1024
const GPU_CACHE_BUDGET = 128 * 1024 * 1024
function capGpuBufferCache(): Plugin {
  const table = /new Map\(\[\[64,\s*250\][^)]*\]\)/
  const F = 'globalThis.__ortFree'
  // Tampon libéré : gardé seulement s'il reste de la place dans le budget.
  const keep = /(\w+)===void 0\|\|(\w+)\.length>=\1\?(\w+)\.destroy\(\):\2\.push\(\3\)/g
  // Tampon repris dans la réserve (deux écritures selon la version minifiée).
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
      // Version d'ONNX Runtime différente : on refuse de construire plutôt que de laisser fuir la mémoire.
      if (n.keep !== 2 || n.reuse < 1 || n.dispose !== 1) throw new Error(`cap-gpu-buffer-cache : motifs introuvables dans ${id} (${JSON.stringify(n)})`)
      out = out
        .replace(keep, `$1===void 0||$2.length>=$1||(${F}||0)+$3.size>${GPU_CACHE_BUDGET}?$3.destroy():($2.push($3),${F}=(${F}||0)+$3.size)`)
        .replace(reuseA, `$1.length>0?($2=$1.pop(),${F}-=$2.size,$2):`)
        .replace(reuseB, `$1&&$1.length>0?(globalThis.__ortTmp=$1.pop(),${F}-=globalThis.__ortTmp.size,globalThis.__ortTmp):`)
        .replace(dispose, `dispose(){${F}=0;this.freeBuffers.forEach`)
      return { code: out, map: null }
    },
  }
}

// Chemins relatifs : le site marche quelle que soit l'adresse (GitHub Pages ou local).
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version) },
  worker: { format: 'es', plugins: () => [capGpuBufferCache()] },
  build: { target: 'es2022' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  plugins: [
    capGpuBufferCache(),
    {
      // version.json permet à l'app de voir qu'une nouvelle version est en ligne.
      name: 'version-file',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) })
      },
    },
  ],
})
