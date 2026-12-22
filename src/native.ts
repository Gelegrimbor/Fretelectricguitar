/** Bridge to the Android side (ListenPlugin.java). */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { Run } from './neural'
type Stems = { bass: string; other: string; guitar: string }
const Listen = registerPlugin<{
  run(o: { model: string; data: string; dims: number[] }): Promise<{ out: string[] }>
  separate(o: { pcm: string }): Promise<Stems>
  stop(): Promise<void>
  addListener(e: 'progress', f: (d: { p: number }) => void): Promise<PluginListenerHandle>
}>('Listen')
export const isPhone = Capacitor.isNativePlatform()

export function toBase64(b: Uint8Array) { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s) }
export const fromBase64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))

export const runNative: Run = async (model, input) => {
  const r = await Listen.run({ model, dims: input.dims, data: toBase64(new Uint8Array(input.data.buffer, input.data.byteOffset, input.data.byteLength)) })
  return r.out.map(o => new Float32Array(fromBase64(o).buffer))
}
export type Parts = { bass: Float32Array; other: Float32Array; guitar: Float32Array }
/** Left and right at 44.1 kHz to separate instruments, mono, same rate. */
export async function separate(left: Float32Array, right: Float32Array, progress: (p: number) => void): Promise<Parts> {
  const pcm = new Int16Array(left.length * 2), c = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v * 32768)))
  for (let i = 0; i < left.length; i++) { pcm[2 * i] = c(left[i]); pcm[2 * i + 1] = c(right[i]) }
  const h = await Listen.addListener('progress', d => progress(d.p))
  try {
    const r = await Listen.separate({ pcm: toBase64(new Uint8Array(pcm.buffer)) })
    const f = (s: string) => Float32Array.from(new Int16Array(fromBase64(s).buffer), v => v / 32768)
    return { bass: f(r.bass), other: f(r.other), guitar: f(r.guitar) }
  } finally { void h.remove() }
}
export const stopSeparating = () => { if (isPhone) void Listen.stop() }
