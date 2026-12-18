// Doit être importé avant ppu-paddle-ocr : les fichiers WebAssembly d'ONNX Runtime
// sont servis par l'app elle-même (dossier public/ort), pas par un CDN.
import * as ort from 'onnxruntime-web'

ort.env.wasm.wasmPaths = new URL(`${import.meta.env.BASE_URL}ort/`, self.location.origin).href

export { ort }
