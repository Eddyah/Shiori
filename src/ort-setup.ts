// Doit être importé avant ppu-paddle-ocr : les fichiers WebAssembly d'ONNX Runtime
// sont servis par l'app elle-même (dossier public/ort), pas par un CDN.
import * as ort from 'onnxruntime-web'
import { appBase } from './base'

ort.env.wasm.wasmPaths = new URL('ort/', appBase).href

export { ort }
