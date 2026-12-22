/** Log-mel spectrogram for the Beat This! model: 128 Slaney mel bands, 50 frames a second. */
import { FFT, RATE } from './dsp'
export const MELS = 128, MEL_HOP = 441
const N = 1024, LO = 30, HI = 11000
const toMel = (f: number) => (f < 1000 ? f * 3 / 200 : 15 + 27 * Math.log(f / 1000) / Math.log(6.4)), toHz = (m: number) => (m < 15 ? m * 200 / 3 : 1000 * Math.exp((m - 15) * Math.log(6.4) / 27))
const BANDS = (() => {
  const edges = Array.from({ length: MELS + 2 }, (_, i) => toHz(toMel(LO) + (toMel(HI) - toMel(LO)) * i / (MELS + 1)))
  return Array.from({ length: MELS }, (_, b) => {
    const [l, c, r] = edges.slice(b, b + 3), w: [number, number][] = []
    for (let k = 0; k <= N / 2; k++) { const f = k * RATE / N, v = Math.min((f - l) / (c - l), (r - f) / (r - c)); if (v > 0) w.push([k, v]) }
    return w
  })
})()
export function logMel(x: Float32Array) {
  const frames = Math.floor(x.length / MEL_HOP) + 1, out = new Float32Array(frames * MELS), fft = new FFT(N), re = new Float64Array(N), im = new Float64Array(N), mag = new Float64Array(N / 2 + 1), last = x.length - 1
  const at = (i: number) => { if (last < 1) return x[0] ?? 0; if (i < 0) i = -i; if (i > last) i = 2 * last - i; return x[Math.max(0, i)] ?? 0 }
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < N; i++) { re[i] = at(t * MEL_HOP - N / 2 + i) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0 }
    fft.run(re, im)
    for (let k = 0; k <= N / 2; k++) mag[k] = Math.hypot(re[k], im[k]) / Math.sqrt(N)
    BANDS.forEach((b, m) => { let s = 0; for (const [k, w] of b) s += w * mag[k]; out[t * MELS + m] = Math.log1p(1000 * s) })
  }
  return { mel: out, frames }
}
