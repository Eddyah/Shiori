import { execSync } from 'node:child_process'
import { defineConfig } from 'vite'

// Version de l'app : commit et date du build, affichée dans le panneau.
const sha = (process.env.GITHUB_SHA ?? execSync('git rev-parse HEAD').toString()).trim().slice(0, 7)
const date = new Date().toISOString().slice(0, 16).replace('T', ' ')
const version = `${sha} (${date} UTC)`

// Chemins relatifs : le site marche quelle que soit l'adresse (GitHub Pages ou local).
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version) },
  worker: { format: 'es' },
  build: { target: 'es2022' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  plugins: [
    {
      // version.json permet à l'app de voir qu'une nouvelle version est en ligne.
      name: 'version-file',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) })
      },
    },
  ],
})
