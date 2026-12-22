/** Browser stand-in for the native model runner. Slower; used for development. */
import * as ort from 'onnxruntime-web/wasm'
import type { Run } from './neural'
const open = new Map<string, Promise<ort.InferenceSession>>()
export function webRun(base: string): Run {
  ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error'
  return async (model, input) => {
    if (!open.has(model)) open.set(model, ort.InferenceSession.create(new URL(`models/${model === 'chords' ? 'btc' : 'beat'}.onnx`, base).href, { executionProviders: ['wasm'] }))
    const s = await open.get(model)!, r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input.data, input.dims) })
    return s.outputNames.map(n => r[n].data as Float32Array)
  }
}
