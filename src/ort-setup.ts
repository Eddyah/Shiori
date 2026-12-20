// Must be imported before ppu-paddle-ocr: the ONNX Runtime WebAssembly files
// are served by the app itself (public/ort folder), not by a CDN.
import * as ort from 'onnxruntime-web'
import { appBase } from './base'

ort.env.wasm.wasmPaths = new URL('ort/', appBase).href

export { ort }
