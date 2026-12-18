import { defineConfig } from 'vite'

// Chemins relatifs : le site marche quelle que soit l'adresse (GitHub Pages ou local).
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
})
