import { type Analysis, RATE } from './dsp'
import { runNative } from './native'
import { OPEN, type Shape } from './theory'

export async function decode(b: Blob): Promise<Float32Array> {
  const buf = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await b.arrayBuffer())
  const out = new Float32Array(buf.length)
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels }
  return out
}
export function analyzeInWorker(x: Float32Array, onStep: (p: number, s: string) => void) {
  return new Promise<Analysis>((ok, no) => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = ({ data }) => {
      if (data.run) { runNative(data.model, data.input).then(out => w.postMessage({ ran: data.run, out }), e => w.postMessage({ ran: data.run, error: String(e?.message ?? e) })); return }
      if (data.done || data.error) w.terminate()
      if (data.done) ok(data.done); else if (data.error) no(new Error(data.error)); else onStep(data.p, data.step)
    }
    w.onerror = e => { w.terminate(); no(new Error(e.message)) }
    w.postMessage({ audio: x, base: document.baseURI }, [x.buffer])
  })
}
/** Stereo at 44.1 kHz between two times, for the instrument separator. */
export async function decodePart(b: Blob, from: number, to: number) {
  const buf = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await b.arrayBuffer()), a = Math.floor(from * 44100), z = Math.min(buf.length, Math.ceil(to * 44100))
  const l = buf.getChannelData(0).slice(a, z); return { left: l, right: buf.numberOfChannels > 1 ? buf.getChannelData(1).slice(a, z) : l }
}
/** 44.1 kHz to 22.05 kHz with a small smoothing filter. */
export function halfRate(x: Float32Array) {
  const out = new Float32Array(x.length >> 1)
  for (let i = 0; i < out.length; i++) { const k = 2 * i; out[i] = 0.5 * x[k] + 0.29 * ((x[k - 1] ?? 0) + (x[k + 1] ?? 0)) - 0.04 * ((x[k - 3] ?? 0) + (x[k + 3] ?? 0)) }
  return out
}
/** Recorder output has no duration and will not seek, so recordings are kept as WAV. */
export function toWav(x: Float32Array) {
  const v = new DataView(new ArrayBuffer(44 + x.length * 2)), str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, x.length * 2, true)
  x.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true))
  return new Blob([v.buffer as ArrayBuffer], { type: 'audio/wav' })
}

let ctx: AudioContext | null = null
export function output() { ctx ??= new AudioContext(); void ctx.resume(); return ctx }
/** Plucked-string sound so you can hear what a chord should sound like. */
export function strum(s: Shape, capo = 0, gap = 0.045, only?: number) {
  const c = output(), sr = c.sampleRate, len = sr * 2
  let k = 0
  s.f.forEach((f, i) => {
    if (f < 0 || (only !== undefined && only !== i)) return
    const p = sr / (440 * 2 ** ((OPEN[i] + f + capo - 69) / 12)) - 0.5, n = Math.floor(p), fr = p - n
    const b = c.createBuffer(1, len, sr), d = b.getChannelData(0)
    for (let j = 0; j < len; j++) d[j] = j <= n ? Math.random() * 2 - 1 : 0.4985 * ((d[j - n - 1] * fr + d[j - n] * (1 - fr)) + (d[j - n - 1] * (1 - fr) + d[Math.max(0, j - n - 2)] * fr))
    const src = c.createBufferSource(), g = c.createGain(); src.buffer = b; g.gain.value = 0.22
    src.connect(g).connect(c.destination); src.start(c.currentTime + 0.02 + gap * k++)
  })
}
export function click(at: number, strong: boolean) {
  const c = output(), o = c.createOscillator(), g = c.createGain()
  o.frequency.value = strong ? 1500 : 950; g.gain.setValueAtTime(0.3, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.06)
  o.connect(g).connect(c.destination); o.start(at); o.stop(at + 0.07)
}
/** Steady clicks scheduled ahead on the audio clock. onTick fires as each one sounds. */
export function metronome(bpm: number, perBeat: number, onTick: (n: number) => void) {
  const c = output(); let next = c.currentTime + 0.15, n = 0
  const pending: { at: number; n: number }[] = []
  const id = setInterval(() => {
    while (next < c.currentTime + 0.2) { if (n % perBeat === 0) click(next, n % (4 * perBeat) === 0); pending.push({ at: next, n: n++ }); next += 60 / bpm / perBeat }
    while (pending.length && pending[0].at <= c.currentTime) onTick(pending.shift()!.n)
  }, 20)
  return () => clearInterval(id)
}

// Phone call-quality processing ruins music, so all of it is off.
const RAW = { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }
export async function openMic(onFrame: (x: Float32Array<ArrayBuffer>) => void) {
  const stream = await navigator.mediaDevices.getUserMedia(RAW), c = new AudioContext({ sampleRate: RATE })
  const a = c.createAnalyser(); a.fftSize = 8192; c.createMediaStreamSource(stream).connect(a)
  const buf = new Float32Array(8192), id = setInterval(() => { a.getFloatTimeDomainData(buf); onFrame(buf) }, 120)
  return () => { clearInterval(id); stream.getTracks().forEach(t => t.stop()); void c.close() }
}
export async function recordMic() {
  const stream = await navigator.mediaDevices.getUserMedia(RAW), r = new MediaRecorder(stream), parts: Blob[] = []
  r.ondataavailable = e => parts.push(e.data); r.start(1000)
  return (keep: boolean) => new Promise<Blob | null>(ok => {
    r.onstop = () => { stream.getTracks().forEach(t => t.stop()); ok(keep ? new Blob(parts, { type: r.mimeType }) : null) }
    r.stop()
  })
}
