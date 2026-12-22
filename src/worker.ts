import { analyze } from './dsp'
self.onmessage = (e: MessageEvent<Float32Array>) => {
  try { self.postMessage({ done: analyze(e.data, (p, step) => self.postMessage({ p, step })) }) }
  catch (err) { self.postMessage({ error: String(err) }) }
}
