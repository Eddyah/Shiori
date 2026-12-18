import { defineConfig } from 'vite'

// Le site est servi par GitHub Pages sous https://eddyah.github.io/toumei/
export default defineConfig({
  base: '/toumei/',
  worker: { format: 'es' },
  build: { target: 'es2022' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
})
