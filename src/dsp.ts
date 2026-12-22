/** Audio to chords. Pure functions, no DOM, so it runs in a worker and in tests. */
import { type Chord, type Key, type Quality, INTERVALS, mod, same } from './theory'

export const RATE = 22050
/** `start` and `end` are beat indexes. */
export type Section = { label: string; start: number; end: number } // beat indexes, end exclusive
export type Analysis = {
  duration: number; bpm: number; key: Key; tuningCents: number
  beats: number[]; chords: Chord[]; confidence: number[]
  bars: number[] /* beat indexes where a bar starts */; sections: Section[]
  /** Deep listen only: the bass note under each beat, or null when unclear. */
  bass?: (number | null)[]
  /** Beats whose chord the player corrected by hand. */
  fixed?: number[]
  /** Version of Deep listen that made this. */
  deep?: number
  smart?: boolean // made with the listening models, not the basic fallback
}

export class FFT {
  private cos: Float64Array; private sin: Float64Array; private rev: Uint32Array
  constructor(readonly n: number) {
    this.cos = new Float64Array(n / 2); this.sin = new Float64Array(n / 2); this.rev = new Uint32Array(n)
    for (let i = 0; i < n / 2; i++) { this.cos[i] = Math.cos(2 * Math.PI * i / n); this.sin[i] = Math.sin(2 * Math.PI * i / n) }
    const bits = Math.log2(n)
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); this.rev[i] = r }
  }
  /** In-place transform; re/im must be length n. */
  run(re: Float64Array, im: Float64Array) {
    const n = this.n
    for (let i = 0; i < n; i++) { const j = this.rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t } }
    for (let size = 2; size <= n; size *= 2) {
      const h = size / 2, step = n / size
      for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < h; j++, k += step) {
        const a = i + j, b = a + h, c = this.cos[k], s = this.sin[k]
        const tr = re[b] * c + im[b] * s, ti = im[b] * c - re[b] * s
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti
      }
    }
  }
}
const hann = (n: number) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n))

type Peak = { midi: number; amp: number }
const N = 8192, HOP = 2048
/** Spectral peaks between ~38 Hz and 2 kHz. Peaks, not raw bins, so drums mostly fall away. */
export function peaksOf(x: Float32Array, start: number, fft: FFT, win: Float64Array): Peak[] {
  const n = fft.n, re = new Float64Array(n), im = new Float64Array(n)
  for (let i = 0; i < n; i++) re[i] = (x[start + i] ?? 0) * win[i]
  fft.run(re, im)
  const lo = Math.floor(38 * n / RATE), hi = Math.ceil(2000 * n / RATE), mag = new Float64Array(hi + 2)
  let max = 0
  for (let i = lo - 1; i <= hi + 1; i++) { mag[i] = Math.hypot(re[i], im[i]); if (mag[i] > max) max = mag[i] }
  const out: Peak[] = []
  if (max < 1e-3) return out
  for (let i = lo; i <= hi; i++) if (mag[i] > max * 0.015 && mag[i] > mag[i - 1] && mag[i] >= mag[i + 1]) {
    const a = Math.log(mag[i - 1] + 1e-9), b = Math.log(mag[i]), c = Math.log(mag[i + 1] + 1e-9)
    const d = 0.5 * (a - c) / (a - 2 * b + c || 1)
    out.push({ midi: 69 + 12 * Math.log2((i + d) * RATE / n / 440), amp: Math.sqrt(mag[i] / max) })
  }
  return out
}

export function tuningOffset(frames: Peak[][]) {
  let s = 0, c = 0
  for (const f of frames) for (const p of f) if (p.midi > 50) { const a = 2 * Math.PI * p.midi; s += p.amp * Math.sin(a); c += p.amp * Math.cos(a) }
  return Math.atan2(s, c) / (2 * Math.PI) // semitones, -0.5..0.5
}

/** Chosen with scripts/bench.ts, which scores settings over many random songs. */
export const TUNE = { bassLow: 28, bassWeight: 0.12, change: 0.11, bare: 0.35, pool: 1.2, rawMix: 0.4, nnChange: 3, nnOld: 4, nnFloor: 0.01, bassFit: 1, third: 0.4, thirdOver: 5, faint: 0.2, tight: 100, prior: 115, spread: 0.7 }
export const LOW = 28, BINS = 72 // semitone spectrum, E1 to E7
/** 0-11 chroma, 12-23 bass chroma, 24+ semitone spectrum in linear amplitude. */
export const WIDTH = 24 + BINS
export function chromaOf(peaks: Peak[], tune: number) {
  const v = new Float64Array(WIDTH)
  for (const p of peaks) {
    const m = p.midi - tune, near = Math.round(m), g = Math.exp(-(((m - near) / 0.25) ** 2)), w = p.amp * g
    if (near >= 45) v[mod(near)] += w * (near > 84 ? 0.5 : 1)
    if (near >= TUNE.bassLow && near <= 55) v[12 + mod(near)] += w
    if (near >= LOW && near < LOW + BINS) v[24 + near - LOW] += p.amp * w
  }
  return v
}

/** Note dictionary: each note is a fundamental plus overtones that fade by a constant factor. */
const NOTES = 56, DECAY = 0.9
const DICT = Array.from({ length: NOTES }, (_, n) => {
  const col = new Float64Array(BINS)
  for (let h = 1; h <= 12; h++) { const b = Math.round(n + 12 * Math.log2(h)); if (b < BINS) col[b] += DECAY ** (h - 1) }
  return col
})
const GRAM = DICT.map(a => DICT.map(b => a.reduce((t, x, i) => t + x * b[i], 0)))
/** Non-negative least squares: which notes, overtones included, best explain this spectrum? */
export function notesIn(spec: ArrayLike<number>) {
  const y = DICT.map(c => c.reduce((t, x, i) => t + x * spec[i], 0)), max = Math.max(...y) || 1
  const x = y.map(v => v / max)
  for (let it = 0; it < 150; it++) for (let n = 0; n < NOTES; n++) {
    let r = y[n] / max; const g = GRAM[n]
    for (let k = 0; k < NOTES; k++) if (k !== n) r -= g[k] * x[k]
    x[n] = Math.max(0, r / g[n])
  }
  return x // index 0 = midi LOW
}
function unit(v: ArrayLike<number>) {
  let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * v[i]
  s = Math.sqrt(s) || 1
  return Float64Array.from(v, x => x / s)
}
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s }

/** Detector vocabulary with a penalty: rarer chord types must fit clearly better to win. */
const VOCAB: [Quality, number][] = [['', 0], ['m', 0], ['5', 0.035], ['7', 0.04], ['m7', 0.04], ['maj7', 0.04], ['sus4', 0.045], ['sus2', 0.045], ['dim', 0.05]]
/** Each chord tone also brings its overtones (octave, fifth, major third). */
function template(root: number, q: Quality) {
  const v = new Float64Array(12)
  for (const i of INTERVALS[q]) { const r = root + i; v[mod(r)] += 1; v[mod(r + 7)] += 0.3; v[mod(r + 4)] += 0.15 }
  return unit(v)
}
export const STATES = VOCAB.flatMap(([q, pen]) => Array.from({ length: 12 }, (_, root) => ({ chord: { root, q } as Chord, pen, t: template(root, q), root })))

/** Fit of a chroma vector against every chord state. */
export function scoreChords(v: Float64Array) {
  const full = unit(v.subarray(0, 12)), bass = v.subarray(12, 24), top = Math.max(...bass) || 1
  return STATES.map(s => dot(full, s.t) - s.pen + TUNE.bassWeight * bass[s.root] / top)
}

/** The clearest bass note (0-11) under each beat, from the separated bass, or null. `sure` runs 0 to 1. */
export function bassLine(x: Float32Array, beats: number[], tune = 0): { note: number | null; sure: number }[] {
  const level = (a: number, z: number) => { let s = 0; for (let i = a; i < z; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, z - a)) }, floor = Math.max(0.002, level(0, x.length) * 0.15)
  return beats.map((b, i) => {
    const e = beats[i + 1] ?? x.length / RATE, a = Math.floor(b * RATE), z = Math.min(x.length, Math.floor(e * RATE)), votes = new Float64Array(12), size = 4096, step = Math.max(256, Math.floor((z - a - size) / 6))
    let n = 0
    // The start of the beat counts most: later notes are often on their way to the next chord.
    for (let s = a + 400, k = 0; s + size <= Math.min(x.length, z + 1200); s += step, k++) {
      const l = level(s, s + size); if (l < floor) continue
      const p = detectPitch(x.subarray(s, s + size), 30), w = l * (k < 3 ? 1.5 : 1); n += w
      if (p !== null && p - tune < 56) votes[mod(Math.round(p - tune))] += w
    }
    const best = votes.indexOf(Math.max(...votes)), sure = n ? votes[best] / n : 0
    return { note: sure > 0.4 ? best : null, sure }
  })
}
/** True when neither third is really there: a power chord. */
function isBare(root: number, v: Float64Array) {
  const loud = new Float64Array(12)
  notesIn(v.subarray(24)).forEach((a, n) => { if (n + LOW >= 40) loud[mod(n + LOW - root)] += a })
  return Math.max(loud[3], loud[4]) < TUNE.bare * Math.max(loud[0], loud[7]) && loud[7] > 0.2 * loud[0]
}
/** Which third one separated instrument clearly plays over this root: major, minor or neither. */
function thirdIn(root: number, beats: Float64Array[], enough = TUNE.third): { q: '' | 'm'; level: number } | null {
  const spec = new Float64Array(BINS), loud = new Float64Array(12); for (const v of beats) for (let k = 0; k < BINS; k++) spec[k] += v[24 + k]
  notesIn(spec).forEach((a, n) => { if (n + LOW >= 48) loud[mod(n + LOW - root)] += a })
  const want = loud[3] > loud[4] ? 3 : 4, level = loud[want] / (Math.max(...loud) || 1)
  return level > enough && loud[want] > TUNE.thirdOver * loud[7 - want] ? { q: want === 3 ? 'm' : '', level } : null
}
/** Choose the chord type for a known root, weighing the raw spectrum against the separated notes. */
export function refineQuality(root: number, v: Float64Array): Quality {
  const raw = unit(v.subarray(0, 12)), pc = new Float64Array(12), loud = new Float64Array(12)
  notesIn(v.subarray(24)).forEach((a, n) => { if (n + LOW >= 40) { const i = mod(n + LOW - root); pc[i] += Math.sqrt(a); loud[i] += a } })
  const clean = unit(pc)
  const bare = Math.max(loud[3], loud[4]) < TUNE.bare * Math.max(loud[0], loud[7]) && loud[7] > 0.2 * loud[0]
  let best = -9, q: Quality = ''
  for (const s of STATES) if (s.root === root) {
    const type = s.chord!.q
    if (bare ? !['5', 'sus2', 'sus4'].includes(type) : type === '5') continue
    const t = new Float64Array(12); INTERVALS[type].forEach((i, k) => (t[i] = [1, 0.8, 0.8, 0.6][k]))
    const score = TUNE.rawMix * dot(raw, s.t) + (1 - TUNE.rawMix) * dot(clean, unit(t)) - (type.startsWith('sus') ? 0.07 : s.pen)
    if (score > best) { best = score; q = type }
  }
  return q
}

export function onsetEnvelope(x: Float32Array) {
  const n = 1024, hop = 256, fft = new FFT(n), win = hann(n), frames = Math.max(1, Math.floor((x.length - n) / hop) + 1)
  const env = new Float64Array(frames), re = new Float64Array(n), im = new Float64Array(n), bands = 32
  let prev = new Float64Array(bands)
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < n; i++) { re[i] = x[f * hop + i] * win[i]; im[i] = 0 }
    fft.run(re, im)
    const cur = new Float64Array(bands)
    for (let i = 1; i < n / 2; i++) cur[Math.min(bands - 1, Math.floor(bands * Math.log2(1 + i) / 9))] += re[i] * re[i] + im[i] * im[i]
    let flux = 0
    for (let b = 0; b < bands; b++) { cur[b] = Math.log(1 + 100 * cur[b]); if (f) flux += Math.max(0, cur[b] - prev[b]) }
    env[f] = flux; prev = cur
  }
  // Remove the slow trend so quiet and loud passages count alike.
  const w = 43, out = new Float64Array(frames), sum = new Float64Array(frames + 1)
  for (let i = 0; i < frames; i++) sum[i + 1] = sum[i] + env[i]
  for (let i = 0; i < frames; i++) { const a = Math.max(0, i - w), b = Math.min(frames, i + w + 1); out[i] = Math.max(0, env[i] - (sum[b] - sum[a]) / (b - a)) }
  const sd = Math.sqrt(out.reduce((t, e) => t + e * e, 0) / frames) || 1
  return { env: out.map(e => e / sd), fps: RATE / hop, delay: n / 2 / RATE }
}

/** Raise when Deep listen gets better, so songs done earlier are offered a quick update. */
export const DEEP = 2
export type BeatProbs = { beat: Float32Array; down: Float32Array }
export function trackBeats(x: Float32Array, model?: BeatProbs) {
  const own = model ? null : onsetEnvelope(x), env = model ? Float64Array.from(model.beat, v => v * 6) : own!.env, fps = model ? 50 : own!.fps, delay = own?.delay ?? 0, n = env.length
  const ac = (lag: number) => { let s = 0; for (let i = lag; i < n; i++) s += env[i] * env[i - lag]; return s / Math.max(1, n - lag) }
  const lo = Math.floor(fps * 60 / 210), hi = Math.ceil(fps * 60 / 50), cache = new Map<number, number>()
  const at = (l: number) => { l = Math.round(l); if (l >= n) return 0; if (!cache.has(l)) cache.set(l, ac(l)); return cache.get(l)! }
  let period = fps / 2, best = -1
  for (let l = lo; l <= hi; l += 0.25) {
    const bpm = 60 * fps / l, prior = Math.exp(-0.5 * (Math.log2(bpm / TUNE.prior) / TUNE.spread) ** 2)
    const s = (at(l) + 0.5 * at(2 * l) + 0.5 * at(4 * l)) * prior
    if (s > best) { best = s; period = l }
  }
  const score = new Float64Array(n), from = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    let b = 0, bj = -1
    for (let j = Math.max(0, Math.round(i - 2 * period)); j <= i - period / 2; j++) {
      const s = score[j] - TUNE.tight * Math.log((i - j) / period) ** 2
      if (s > b) { b = s; bj = j }
    }
    score[i] = env[i] + b; from[i] = bj
  }
  let i = n - 1
  for (let j = Math.max(0, n - Math.ceil(period)); j < n; j++) if (score[j] > score[i]) i = j
  const beats: number[] = []
  for (; i >= 0; i = from[i]) beats.push(i / fps + delay)
  beats.reverse()
  const dur = x.length / RATE, p = period / fps
  if (!beats.length) beats.push(0)
  while (beats[0] > p * 0.75) beats.unshift(beats[0] - p) // cover a quiet intro
  while (beats[beats.length - 1] + p < dur - p / 2) beats.push(beats[beats.length - 1] + p)
  const gaps = beats.slice(1).map((b, k) => b - beats[k]).sort((a, b) => a - b)
  // Average the ordinary gaps: single gaps are rounded to a frame, which alone would misread the tempo by a few percent.
  const mid = gaps[gaps.length >> 1], usual = gaps.filter(g => Math.abs(g / mid - 1) < 0.1)
  return { beats, bpm: usual.length ? 60 * usual.length / usual.reduce((a, b) => a + b, 0) : 60 / p }
}

/** Choose bar starts so bars keep a steady length, but allow the odd short or long bar the music asks for. */
export function findBars(down: number[]): number[] {
  if (!down.length) return []
  const n = down.length, peaks = down.flatMap((d, i) => (d > 0.5 ? [i] : [])), count = new Array<number>(9).fill(0)
  peaks.slice(1).forEach((p, i) => { const g = p - peaks[i]; if (g >= 2 && g <= 7) count[g]++ })
  count[4] += 1 // when in doubt, 4/4
  const usual = count.indexOf(Math.max(...count)), best = new Float64Array(n).fill(-Infinity), from = new Int32Array(n).fill(-1)
  const gain = (i: number) => Math.max(-3, Math.min(3, Math.log((down[i] + 0.02) / (1 - down[i] + 0.02))))
  for (let i = 0; i < n; i++) {
    if (i < usual) best[i] = gain(i)
    for (let len = 2; len <= 7; len++) if (i >= len) { const s = best[i - len] + gain(i) + 1.5 * (len / usual - 1) - (len === usual ? 0 : 4); if (s > best[i]) { best[i] = s; from[i] = i - len } }
  }
  let end = Math.max(0, n - usual)
  for (let i = end; i < n; i++) if (best[i] > best[end]) end = i
  const bars: number[] = []; for (let i = end; i >= 0; i = from[i]) bars.unshift(i)
  return bars
}

const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
/** Notes give the scale. `rest` (share of time each chord root is held) decides which note is home. */
export function findKey(chroma: ArrayLike<number>, rest: { maj: number[]; min: number[] } = { maj: Array(12).fill(0), min: Array(12).fill(0) }): Key {
  const centre = (v: ArrayLike<number>) => { const a = Array.from(v), m = a.reduce((x, y) => x + y) / 12; return unit(a.map(x => x - m)) }
  const c = centre(chroma)
  let best = -2, key: Key = { root: 0, minor: false }
  for (let r = 0; r < 12; r++) for (const minor of [false, true]) {
    const p = centre(Array.from({ length: 12 }, (_, i) => (minor ? MIN : MAJ)[mod(i - r)])), s = dot(c, p) + 0.5 * (minor ? rest.min : rest.maj)[r]
    if (s > best) { best = s; key = { root: r, minor } }
  }
  return key
}

/** Group bars into blocks, then give blocks that sound alike the same letter. */
export function findSections(bar: Float64Array[], bars: number[], beatCount: number): Section[] {
  const n = bar.length
  if (n < 8) return [{ label: 'A', start: 0, end: beatCount }]
  const v = bar.map(unit), size = 4, cuts = [0]
  const nov = v.map((_, i) => {
    if (i < 2 || i > n - 2) return 0
    let within = 0, cross = 0, a = 0, b = 0
    for (let p = Math.max(0, i - size); p < Math.min(n, i + size); p++) for (let q = Math.max(0, i - size); q < Math.min(n, i + size); q++) {
      if ((p < i) === (q < i)) { within += dot(v[p], v[q]); a++ } else { cross += dot(v[p], v[q]); b++ }
    }
    return within / a - cross / b
  })
  const mean = nov.reduce((a, b) => a + b) / n
  for (let i = 4; i <= n - 4; i++) {
    const near = nov.slice(Math.max(0, i - 3), i + 4)
    if (nov[i] > mean * 1.25 && nov[i] === Math.max(...near) && i - cuts[cuts.length - 1] >= 4) cuts.push(i)
  }
  // Nobody learns 30 bars at once: split long stretches into 8-bar pieces.
  const fine = cuts.flatMap((c, k) => { const e = cuts[k + 1] ?? n, o = []; for (let i = c; i < e; i += 8) if (i === c || e - i >= 4) o.push(i); return o })
  const protos: Float64Array[][] = []
  return fine.map((c, k) => {
    const e = fine[k + 1] ?? n, seg = v.slice(c, e)
    const alike = protos.map(p => { const m = Math.min(p.length, seg.length); let s = 0; for (let i = 0; i < m; i++) s += dot(p[i], seg[i]); return s / m })
    let id = alike.indexOf(Math.max(...alike, -1))
    if (id < 0 || alike[id] < 0.9) { id = protos.length; protos.push(seg) }
    return { label: String.fromCharCode(65 + (id % 26)), start: k ? bars[c] : 0, end: fine[k + 1] ? bars[e] : beatCount }
  })
}

/** The model's 14 chord types, in its order, folded into the ones this app teaches. */
const FOLD: Quality[] = ['m', '', 'dim', '', 'm', '', 'm7', 'm', 'maj7', '7', 'dim', 'dim', 'sus2', 'sus4']
const MODEL_TYPES: Quality[] = ['', 'm', '7', 'maj7', 'm7', 'sus2', 'sus4', 'dim']
/** Best chord path through the model's per-frame probabilities, one chord per beat. */
function modelPath(m: { p: Float32Array; frames: number }, beats: number[], duration: number, old: number[][], low?: { note: number | null; sure: number }[]) {
  const S = 12 * MODEL_TYPES.length + 1, back: Int16Array[] = [], probs: Float64Array[] = []
  let prev = new Float64Array(S)
  beats.forEach((b, i) => {
    const e = beats[i + 1] ?? duration, f0 = Math.max(0, Math.round(b * RATE / HOP)), f1 = Math.max(f0 + 1, Math.round(e * RATE / HOP)), q = new Float64Array(S)
    let n = 0
    for (let f = f0; f < f1 && f < m.frames; f++, n++) for (let k = 0; k < 170; k++) q[k < 168 ? Math.floor(k / 14) * MODEL_TYPES.length + MODEL_TYPES.indexOf(FOLD[k % 14]) : S - 1] += m.p[f * 170 + k]
    for (let k = 0; k < S; k++) q[k] /= n || 1
    probs.push(q)
    let bi = 0; for (let s = 1; s < S; s++) if (prev[s] > prev[bi]) bi = s
    const cur = new Float64Array(S), bk = new Int16Array(S), jump = prev[bi] - TUNE.nnChange
    for (let s = 0; s < S; s++) {
      bk[s] = prev[s] >= jump ? s : bi
      const c = s < S - 1 ? old[i][VOCAB.findIndex(v => v[0] === MODEL_TYPES[s % MODEL_TYPES.length]) * 12 + Math.floor(s / MODEL_TYPES.length)] : 0.5
      // The separated bass hardly ever plays a note outside the chord. It is often not the root, so that earns no bonus.
      const bn = low?.[i], root = Math.floor(s / MODEL_TYPES.length)
      const fit = !bn || bn.note === null || s === S - 1 || INTERVALS[MODEL_TYPES[s % MODEL_TYPES.length]].includes(mod(bn.note - root)) ? 0 : -bn.sure * TUNE.bassFit
      cur[s] = Math.max(prev[s], jump) + Math.log(q[s] + TUNE.nnFloor) + TUNE.nnOld * c + fit
    }
    back.push(bk); prev = cur
  })
  let s = prev.indexOf(Math.max(...prev)); const path = new Array<number>(beats.length)
  for (let i = beats.length - 1; i >= 0; i--) { path[i] = s; s = back[i][s] }
  return path.map((k, i) => {
    if (k === S - 1) return { chord: null as Chord, sure: probs[i][k] }
    const root = Math.floor(k / MODEL_TYPES.length); let sum = 0
    for (let t = 0; t < MODEL_TYPES.length; t++) sum += probs[i][root * MODEL_TYPES.length + t]
    return { chord: { root, q: MODEL_TYPES[k % MODEL_TYPES.length] } as Chord, sure: sum }
  })
}

/** Separated instruments, 22 kHz mono, the same length as the song. */
export type Parts = { bass: Float32Array; other: Float32Array; guitar: Float32Array }
export function analyze(x: Float32Array, progress: (p: number, step: string) => void = () => {}, model?: { p: Float32Array; frames: number }, rhythm?: BeatProbs, parts?: Parts): Analysis {
  progress(0.02, 'Finding the beat')
  const { beats, bpm } = trackBeats(x, rhythm)
  progress(0.3, 'Listening to the notes')
  const fft = new FFT(N), win = hann(N), frames: Peak[][] = [], pad = N / 2
  const padded = new Float32Array(x.length + N); padded.set(x, pad)
  for (let s = 0; s < x.length; s += HOP) { frames.push(peaksOf(padded, s, fft, win)); if (frames.length % 100 === 0) progress(0.3 + 0.5 * s / x.length, 'Listening to the notes') }
  const tune = tuningOffset(frames), chroma = frames.map(f => chromaOf(f, tune))
  progress(0.82, 'Working out the chords')
  const duration = x.length / RATE, total = new Float64Array(12)
  const gather = (from: Float64Array[]) => beats.map((b, i) => {
    const e = beats[i + 1] ?? duration, v = new Float64Array(WIDTH)
    // Skip the first instant of the beat, where the last chord still rings.
    const a = Math.ceil((b + (e - b) * 0.15) * RATE / HOP), z = Math.max(a + 1, Math.floor(e * RATE / HOP) + 1)
    for (let f = a; f < z && f < from.length; f++) for (let k = 0; k < WIDTH; k++) v[k] += from[f][k]
    return v
  })
  const perBeat = gather(chroma)
  for (const v of perBeat) for (let k = 0; k < 12; k++) total[k] += v[k]
  const rough = findKey(total)
  // Viterbi: best chord path, where each change must be worth it. Changes that fit the key are cheaper.
  const scale = rough.minor ? [0, 2, 3, 5, 7, 8, 10, 11] : [0, 2, 4, 5, 7, 9, 11]
  const bonus = STATES.map(s => INTERVALS[s.chord!.q].every(i => scale.includes(mod(s.root + i - rough.root))) ? 0.03 : 0)
  const S = STATES.length, back: Int16Array[] = [], silent = perBeat.map(v => Math.max(...v) < 1e-6)
  const obs = perBeat.map(v => scoreChords(v))
  let prev = new Float64Array(S)
  obs.forEach(o => {
    let bi = 0; for (let s = 1; s < S; s++) if (prev[s] > prev[bi]) bi = s
    const cur = new Float64Array(S), b = new Int16Array(S)
    for (let s = 0; s < S; s++) { const jump = prev[bi] - TUNE.change; b[s] = prev[s] >= jump ? s : bi; cur[s] = Math.max(prev[s], jump) + o[s] + bonus[s] }
    back.push(b); prev = cur
  })
  let s = prev.indexOf(Math.max(...prev))
  const path = new Array<number>(beats.length)
  for (let i = beats.length - 1; i >= 0; i--) { path[i] = s; s = back[i][s] }
  const chords: Chord[] = new Array(beats.length).fill(null)
  // The path fixes roots and change points. The type is then judged once per whole chord,
  // helped by the other times the song visits the same root.
  const segs: { a: number; z: number; root: number; v: Float64Array }[] = []
  const pool = Array.from({ length: 12 }, () => new Float64Array(WIDTH))
  for (let a = 0; a < beats.length;) {
    let z = a + 1
    while (z < beats.length && path[z] === path[a] && silent[z] === silent[a]) z++
    if (!silent[a]) {
      const v = new Float64Array(WIDTH), root = STATES[path[a]].root
      for (let i = a; i < z; i++) for (let k = 0; k < WIDTH; k++) { v[k] += perBeat[i][k]; pool[root][k] += perBeat[i][k] }
      segs.push({ a, z, root, v })
    }
    a = z
  }
  const size = (v: Float64Array) => v.reduce((t, x) => t + x, 0) || 1
  const pooled = pool.map(v => { const t = size(v); return v.map(x => x / t) })
  for (const g of segs) {
    const t = size(g.v), c = { root: g.root, q: refineQuality(g.root, g.v.map((x, k) => x / t + TUNE.pool * pooled[g.root][k])) }
    for (let i = g.a; i < g.z; i++) chords[i] = c
  }
  const low = parts && bassLine(parts.bass, beats, tune)
  // Each instrument is judged alone: a loud ringing guitar note would otherwise bury a quiet synth's minor third.
  const upper = parts && [parts.guitar, parts.other].map(y => {
    const padY = new Float32Array(y.length + N), out: Float64Array[] = []; padY.set(y, pad)
    for (let s = 0; s < y.length; s += HOP) out.push(chromaOf(peaksOf(padY, s, fft, win), tune))
    return gather(out)
  })
  const clear = new Map<number, Set<string>>() // thirds heard clearly somewhere in the song, by root
  const played = (root: number, a: number, z: number, enough = TUNE.third) => {
    const found = (upper ?? []).map(u => thirdIn(root, u.slice(a, z), enough)).filter(t => t !== null).sort((x, y) => y.level - x.level)
    return found.find(t => scale.includes(mod(root + (t.q ? 3 : 4) - rough.root)))?.q ?? null
  }
  let sure: number[] | null = null
  if (model) {
    const bareRuns: { root: number; a: number; z: number }[] = []
    const best = modelPath(model, beats, duration, obs, low); sure = best.map(b => b.sure)
    for (let a = 0; a < beats.length;) {
      let z = a + 1; const c = best[a].chord
      while (z < beats.length && same(best[z].chord, c)) z++
      let use = c
      if (c && (c.q === '' || c.q === 'm')) {
        // The model never learned power chords, so check for a missing third ourselves.
        const v = new Float64Array(WIDTH); for (let i = a; i < z; i++) for (let k = 0; k < WIDTH; k++) v[k] += perBeat[i][k]
        const t = size(v), third = low && low.slice(a, z).some(l => l.note !== null && [3, 4].includes(mod(l.note - c.root)))
        if (!third && isBare(c.root, v.map((y, k) => y / t + TUNE.pool * pooled[c.root][k]))) {
          const q = played(c.root, a, z); use = { root: c.root, q: q ?? '5' }
          if (q !== null) clear.set(c.root, (clear.get(c.root) ?? new Set()).add(q)); else bareRuns.push({ root: c.root, a, z })
        }
      }
      // A suspended chord has no third, so a clear one means a ringing note was mistaken for the suspension.
      if (c?.q.startsWith('sus')) use = { root: c.root, q: played(c.root, a, z) ?? c.q }
      for (let i = a; i < z; i++) chords[i] = silent[i] ? null : use
      a = z
    }
    // A faint third counts when the song plays the same chord with that third, and only that one, clearly elsewhere.
    for (const { root, a, z } of bareRuns) { const known = clear.get(root), q = known?.size === 1 ? played(root, a, z, TUNE.faint) : null; if (q !== null && known!.has(q)) for (let i = a; i < z; i++) if (chords[i]) chords[i] = { root, q } }
  }
  const rest = { maj: new Array<number>(12).fill(0), min: new Array<number>(12).fill(0) }
  for (const c of chords) if (c) {
    if (c.q !== 'm' && c.q !== 'm7' && c.q !== 'dim') rest.maj[c.root] += 1 / chords.length
    if (['m', 'm7', '5', 'sus2', 'sus4'].includes(c.q)) rest.min[c.root] += 1 / chords.length
  }
  // Songs usually open on their home chord. It settles close calls such as D major against B minor.
  const first = chords.find(Boolean)
  if (first) { if (rest.min[first.root] >= rest.maj[first.root]) rest.min[first.root] += 0.2; else rest.maj[first.root] += 0.2 }
  const key = findKey(total, rest)
  const confidence = path.map((p, i) => {
    if (silent[i]) return 1
    if (sure) return Math.min(1, sure[i])
    // Margin over the best chord with a different root: that is the mistake that would sound wrong.
    let rival = 0; obs[i].forEach((o, k) => { if (STATES[k].root !== STATES[p].root && o > rival) rival = o })
    return Math.max(0, Math.min(1, 0.5 + (obs[i][p] - rival) * 3))
  })
  let bars: number[]
  if (rhythm) bars = findBars(beats.map(b => { const f = Math.round(b * 50); return Math.max(rhythm.down[f - 1] ?? 0, rhythm.down[f] ?? 0, rhythm.down[f + 1] ?? 0) }))
  else {
    const votes = [0, 0, 0, 0]
    chords.forEach((c, i) => { if (i && !same(c, chords[i - 1])) votes[i % 4]++ })
    bars = []; for (let b = votes.indexOf(Math.max(...votes)); b < beats.length; b += 4) bars.push(b)
  }
  const barSound = bars.map((b, i) => {
    const e = bars[i + 1] ?? beats.length, v = new Float64Array(48)
    for (let k = b; k < e; k++) for (let j = 0; j < 24; j++) v[((k - b) * 2 < e - b ? 0 : 24) + j] += perBeat[k][j]
    return v
  })
  progress(0.96, 'Splitting it into sections')
  return { duration, bpm, key, tuningCents: Math.round(tune * 100), beats, chords, confidence, bars, ...(low && { bass: low.map(l => l.note), deep: DEEP }), sections: findSections(barSound, bars, beats.length) }
}

/** How well a live strum matches a target chord, and which of its strings seem quiet. */
export function checkStrum(x: Float32Array, target: Chord, midis: (number | null)[]) {
  const peaks = peaksOf(x, 0, new FFT(N), hann(N))
  let rms = 0; for (const s of x) rms += s * s
  rms = Math.sqrt(rms / x.length)
  if (!target || rms < 0.004 || peaks.length < 2) return null
  const v = chromaOf(peaks, 0), scores = scoreChords(v), top = Math.max(...scores), root = STATES[scores.indexOf(top)].root
  const c = unit(v.subarray(0, 12)), fit = dot(c, template(target.root, target.q))
  const amps = midis.map(m => (m === null ? null : Math.max(0, ...peaks.filter(p => Math.abs(p.midi - m) < 0.45).map(p => p.amp))))
  return { fit, rootOk: root === target.root, heard: root, sure: top > 0.97, quiet: amps.flatMap((a, i) => (a !== null && a < 0.12 ? [i] : [])) }
}

/** Single-note pitch (normalised autocorrelation) for the tuner, as a fractional MIDI number. */
export function detectPitch(x: Float32Array, lowest = 55): number | null {
  const n = Math.min(x.length, 4096), half = n >> 1
  let e = 0; for (let i = 0; i < n; i++) e += x[i] * x[i]
  if (Math.sqrt(e / n) < 0.004) return null
  const lo = Math.floor(RATE / 700), hi = Math.min(half - 1, Math.ceil(RATE / lowest)), d = new Float64Array(hi + 2)
  for (let l = lo - 1; l <= hi + 1; l++) { let a = 0, m = 0; for (let i = 0; i < half; i++) { a += x[i] * x[i + l]; m += x[i] * x[i] + x[i + l] * x[i + l] } d[l] = 2 * a / (m || 1) }
  let top = 0; for (let l = lo; l <= hi; l++) if (d[l] > d[l - 1] && d[l] >= d[l + 1]) top = Math.max(top, d[l])
  if (top < 0.8) return null
  for (let l = lo; l <= hi; l++) if (d[l] > d[l - 1] && d[l] >= d[l + 1] && d[l] > 0.9 * top) {
    const s = 0.5 * (d[l - 1] - d[l + 1]) / (d[l - 1] - 2 * d[l] + d[l + 1] || 1)
    return 69 + 12 * Math.log2(RATE / (l + s) / 440)
  }
  return null
}
