import { analyze } from './dsp'
import { type Run, beatProbs, chordProbs } from './neural'
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t)
const waiting = new Map<number, { ok: (v: Float32Array[]) => void; no: (e: Error) => void }>(); let next = 0
/** A worker cannot reach the native side, so model runs are passed to the page and back. */
const viaPage: Run = (model, input) => new Promise((ok, no) => { waiting.set(++next, { ok, no }); post({ run: next, model, input }, [input.data.buffer]) })

self.onmessage = async (e: MessageEvent) => {
  const m = e.data
  if (m.ran) { const w = waiting.get(m.ran); waiting.delete(m.ran); if (m.error) w?.no(new Error(m.error)); else w?.ok(m.out); return }
  const x: Float32Array = m.audio
  try {
    let chords, beats
    try {
      const run = import.meta.env.MODE === 'apk' ? viaPage : (await import('./web-run')).webRun(m.base)
      beats = await beatProbs(x, run, p => post({ p: 0.02 + p * 0.4, step: 'Finding the beat' }))
      chords = await chordProbs(x, run, p => post({ p: 0.42 + p * 0.28, step: 'Listening for chords' }))
    } catch (err) { console.warn('Listening models unavailable, using the basic listener', err); beats = chords = undefined }
    post({ done: { ...analyze(x, p => post({ p: 0.7 + p * 0.3, step: 'Putting it together' }), chords, beats, m.parts), smart: !!chords } })
  } catch (err) { post({ error: String((err as Error).message ?? err) }) }
}
