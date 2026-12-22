import { type Chord, INTERVALS, shapes, OPEN } from '../src/theory'
import { RATE } from '../src/dsp'
let seed = 7
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
/** Plucked string (Karplus-Strong with fractional delay). */
function pluck(out: Float32Array, at: number, midi: number, len: number, gain: number, bright = 0.5) {
  const period = RATE / (440 * 2 ** ((midi - 69) / 12)) - 0.5, n = Math.floor(period), fr = period - n
  const buf = Float64Array.from({ length: n + 1 }, () => rnd() * 2 - 1)
  let last = 0
  const get = (a: Float64Array, i: number) => a[i % a.length], hist = new Float64Array(len)
  for (let i = 0; i < len && at + i < out.length; i++) {
    const a = i <= n ? get(buf, i) : hist[i - n - 1] * fr + hist[i - n] * (1 - fr)
    const y = 0.997 * (bright * a + (1 - bright) * last); last = a; hist[i] = y; out[at + i] += y * gain
  }
}
export type Opts = { bpm: number; drums?: boolean; bass?: boolean; melody?: boolean; distort?: boolean; detune?: number; strum?: boolean; bassNotes?: number[]; only?: 'bass' | 'guitar' | 'other' }
export function render(beatChords: Chord[], o: Opts, noise = 7) {
  seed = noise * 7919 + 1
  const p = 60 / o.bpm, x = new Float32Array(Math.ceil((beatChords.length * p + 0.5) * RATE)), g = new Float32Array(x.length), t = o.detune ?? 0
  beatChords.forEach((c, i) => {
    const at = Math.floor((0.1 + i * p) * RATE), len = Math.floor(p * 1.1 * RATE)
    if (c) {
      const s = shapes(c)[0]
      if (!o.only || o.only === 'guitar') s.f.forEach((f, k) => { if (f >= 0) pluck(g, at + k * 90, OPEN[k] + f + t, len, 0.16) })
      if (o.bass && (!o.only || o.only === 'bass')) pluck(x, at, 28 + (((o.bassNotes?.[i] ?? c.root) - 4 + 12) % 12) + t, len, 0.5, 0.7)
      if (o.melody && (!o.only || o.only === 'other')) { const iv = INTERVALS[c.q], notes = [iv[i % iv.length], iv[i % iv.length] + (i % 2 ? 2 : 0)]; notes.forEach((m, k) => pluck(x, at + Math.floor(k * p / 2 * RATE), 72 + c.root + m + t, len >> 1, 0.2)) }
    }
    if (o.drums && !o.only) {
      for (let h = 0; h < 2; h++) for (let j = 0; j < 900; j++) { const q = at + Math.floor(h * p / 2 * RATE) + j; if (q < x.length) x[q] += (rnd() - 0.5) * 0.25 * Math.exp(-j / 200) }
      for (let j = 0; j < 4000 && at + j < x.length; j++) x[at + j] += i % 2 ? (rnd() - 0.5) * 0.8 * Math.exp(-j / 900) : 0.9 * Math.sin(2 * Math.PI * (50 * j / RATE + 1.5 * (1 - Math.exp(-j / 400)))) * Math.exp(-j / 1500)
    }
  })
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] + (o.distort ? 0.5 * Math.tanh(g[i] * 8) : g[i]))
  return x
}
