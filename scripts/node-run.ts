import * as ort from 'onnxruntime-node'
import type { Run } from '../src/neural'
const open = new Map<string, ort.InferenceSession>()
export const run: Run = async (model, input) => {
  if (!open.has(model)) open.set(model, await ort.InferenceSession.create(`models/${{ chords: 'btc', beats: 'beat' }[model]}.onnx`, { logSeverityLevel: 3 }))
  const s = open.get(model)!, r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input.data, input.dims) })
  return s.outputNames.map(n => r[n].data as Float32Array)
}
