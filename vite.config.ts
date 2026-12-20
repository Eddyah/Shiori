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
const BIG_BUFFER = 16 * 1024 * 1024
function capGpuBufferCache(): Plugin {
  const table = /new Map\(\[\[64,\s*250\][^)]*\]\)/
  return {
    name: 'cap-gpu-buffer-cache',
    transform(code, id) {
      if (!id.includes('onnxruntime-web') || !table.test(code)) return null
      const out = code.replace(table, (m) =>
        m.replace(/\[(\d+),\s*(\d+)\]/g, (pair, size, count) => (Number(size) >= BIG_BUFFER ? `[${size}, ${Math.min(2, Number(count))}]` : pair)),
      )
      return { code: out, map: null }
    },
  }
}

// transformers.js (traduction, en WebAssembly seulement) importe la version
// WebGPU d'ONNX Runtime : on lui donne la version WebAssembly simple, deux fois
// plus petite (15 Mo au lieu de 29), donc moins de mémoire sur le téléphone.
function plainOrtForTransformers(): Plugin {
  return {
    name: 'plain-ort-for-transformers',
    enforce: 'pre',
    async resolveId(id, importer) {
      if (id !== 'onnxruntime-web/webgpu' || !importer || !/transformers/.test(importer)) return null
      return this.resolve('onnxruntime-web/wasm', importer, { skipSelf: true })
    },
  }
}

// Chemins relatifs : le site marche quelle que soit l'adresse (GitHub Pages ou local).
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version) },
  worker: { format: 'es', plugins: () => [plainOrtForTransformers(), capGpuBufferCache()] },
  build: { target: 'es2022' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  plugins: [
    plainOrtForTransformers(),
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
