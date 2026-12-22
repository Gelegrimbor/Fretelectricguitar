/** Log constant-Q spectrogram, matching what the BTC chord model was trained on (librosa.cqt, 24 bins an octave from C1). */
import { RATE } from './dsp'
export const CHUNK = 10 * RATE, STEPS = 108, BINS = 144
const HOP = 2048, PER_OCTAVE = 24, C1 = 440 * 2 ** ((24 - 69) / 12)
const R = 2 ** (1 / PER_OCTAVE), Q = (R * R + 1) / (R * R - 1)

type Filter = { from: number; re: Float32Array; im: Float32Array; gain: number }
/** Octave 0 is the highest. Each lower octave runs on audio at half the rate, so the filters stay short. */
const BANK: Filter[][] = Array.from({ length: BINS / PER_OCTAVE }, (_, o) => Array.from({ length: PER_OCTAVE }, (_, k) => {
  const f = C1 * 2 ** (BINS / PER_OCTAVE - 1 - o + k / PER_OCTAVE), rate = RATE / 2 ** (o + 1), len = Q * rate / f
  const from = Math.floor(-len / 2), n = Math.floor(len / 2) - from, re = new Float32Array(n), im = new Float32Array(n)
  let sum = 0
  for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n), a = -2 * Math.PI * f * (from + i) / rate; re[i] = w * Math.cos(a); im[i] = w * Math.sin(a); sum += w }
  return { from, re, im, gain: Math.sqrt(Q * RATE / f) / sum }
}))
const TAPS = 47, FIR = (() => {
  const h = Float64Array.from({ length: TAPS }, (_, i) => { const t = i - (TAPS - 1) / 2, x = Math.PI * t / 2; return (t ? Math.sin(x) / x : 1) * (0.42 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / TAPS) + 0.08 * Math.cos(4 * Math.PI * (i + 0.5) / TAPS)) })
  const s = h.reduce((a, b) => a + b); return h.map(v => v / s)
})()
function halve(x: Float32Array) {
  const out = new Float32Array(Math.ceil(x.length / 2)), c = (TAPS - 1) / 2
  for (let i = 0; i < out.length; i++) {
    let s = 0; const a = 2 * i - c, lo = Math.max(0, -a), hi = Math.min(TAPS, x.length - a)
    for (let k = lo; k < hi; k++) s += x[a + k] * FIR[k]
    out[i] = s
  }
  return out
}
/** One 10-second chunk (padded with silence if short) to STEPS x BINS log magnitudes. */
export function logCqt(chunk: Float32Array, out = new Float32Array(STEPS * BINS), at = 0) {
  let x = chunk
  BANK.forEach((octave, o) => {
    x = halve(x); const hop = HOP / 2 ** (o + 1), base = BINS - PER_OCTAVE * (o + 1)
    octave.forEach((f, k) => {
      for (let t = 0; t < STEPS; t++) {
        const a = t * hop + f.from, lo = Math.max(0, -a), hi = Math.min(f.re.length, x.length - a); let re = 0, im = 0
        for (let i = lo; i < hi; i++) { const v = x[a + i]; re += v * f.re[i]; im += v * f.im[i] }
        out[at + t * BINS + base + k] = Math.log(Math.hypot(re, im) * f.gain + 1e-6)
      }
    })
  })
  return out
}
