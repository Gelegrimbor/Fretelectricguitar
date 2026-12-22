/** Feeds audio to the two listening models. How they are run (native, browser, Node) is up to the caller. */
import { BINS, CHUNK, STEPS, logCqt } from './cqt'
import { RATE } from './dsp'
import { MELS, logMel } from './mel'
export type Tensor = { data: Float32Array; dims: number[] }
/** Runs a bundled model by name and returns its outputs in order. */
export type Run = (model: 'chords' | 'beats', input: Tensor) => Promise<Float32Array[]>
export const CLASSES = 170, FRAME = 2048 / RATE
/** Chord probabilities per frame: rows of CLASSES values, one row every FRAME seconds. */
export type ChordProbs = { p: Float32Array; frames: number }

/** BTC chord model (ISMIR 2019, MIT). */
export async function chordProbs(x: Float32Array, run: Run, progress: (p: number) => void = () => {}): Promise<ChordProbs> {
  // Chunks overlap by half and fade into each other, so nothing is judged only from the edge of a chunk.
  const half = STEPS / 2, frames = Math.ceil(x.length / 2048) + 1, p = new Float32Array(frames * CLASSES), weight = new Float32Array(frames)
  const count = Math.max(1, Math.ceil(frames / half))
  for (let c = 0; c < count; c++) {
    const first = (c - 1) * half, at = first * 2048, chunk = new Float32Array(CHUNK)
    for (let i = Math.max(0, -at); i < CHUNK && at + i < x.length; i++) chunk[i] = x[at + i]
    const [out] = await run('chords', { data: logCqt(chunk), dims: [1, STEPS, BINS] })
    for (let t = 0; t < STEPS; t++) {
      const f = first + t; if (f < 0 || f >= frames) continue
      const w = Math.min(t + 1, STEPS - t); weight[f] += w
      for (let k = 0; k < CLASSES; k++) p[f * CLASSES + k] += w * Math.exp(out[t * CLASSES + k])
    }
    progress((c + 1) / count)
  }
  for (let f = 0; f < frames; f++) for (let k = 0; k < CLASSES; k++) p[f * CLASSES + k] /= weight[f] || 1
  return { p, frames }
}

export type BeatProbs = { beat: Float32Array; down: Float32Array }
/** Chance of a beat and of a bar start, 50 times a second. Beat This! small (ISMIR 2024, MIT). */
export async function beatProbs(x: Float32Array, run: Run, progress: (p: number) => void = () => {}): Promise<BeatProbs> {
  const { mel, frames } = logMel(x), size = 1500, border = 6, beat = new Float32Array(frames), down = new Float32Array(frames)
  const sig = (v: number) => 1 / (1 + Math.exp(-v))
  for (let start = -border; start < frames - border; start += size - 2 * border) {
    const input = new Float32Array(size * MELS), a = Math.max(0, start), b = Math.min(frames, start + size)
    input.set(mel.subarray(a * MELS, b * MELS), (a - start) * MELS)
    const [B, D] = await run('beats', { data: input, dims: [1, size, MELS] })
    for (let i = border; i < size - border; i++) if (start + i >= 0 && start + i < frames) { beat[start + i] = sig(B[i]); down[start + i] = sig(D[i]) }
    progress(Math.min(1, b / frames))
  }
  return { beat, down }
}
