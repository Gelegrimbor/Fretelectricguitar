/** Recording playback shared by play-along and riffs: looping, speed without pitch change, screen kept on. */
import { $, choices, field, onChoice, onLeave } from './ui'
export function player(blob: Blob, from: number, to: number, frame: (t: number) => void) {
  const a = new Audio(); a.preservesPitch = true
  let url = '', raf = 0, range: [number, number] = [from, to], shift = 0
  /** `offset` is where the recording starts in song time, for clips that hold only one part. */
  const load = (b: Blob, offset: number, at: number) => {
    const old = url, playing = !a.paused; shift = offset; url = URL.createObjectURL(b); a.src = url; if (old) URL.revokeObjectURL(old)
    a.addEventListener('loadedmetadata', () => { a.currentTime = Math.max(0, at - shift); if (playing) void a.play() }, { once: true })
  }
  load(blob, 0, from)
  const time = () => a.currentTime + shift, seek = (t: number) => { a.currentTime = Math.max(0, t - shift) }
  const tick = () => { if (!a.paused && time() >= range[1] - 0.03) seek(range[0]); if (a.readyState) frame(time()); raf = requestAnimationFrame(tick) }
  raf = requestAnimationFrame(tick)
  a.onended = () => { seek(range[0]); void a.play() }
  let lock: { release(): Promise<void> } | null = null, gone = false
  const nav = navigator as Navigator & { wakeLock?: { request(k: 'screen'): Promise<{ release(): Promise<void> }> } }
  nav.wakeLock?.request('screen').then(l => { if (gone) void l.release(); else lock = l }).catch(() => {})
  onLeave(() => { gone = true; cancelAnimationFrame(raf); a.pause(); a.removeAttribute('src'); URL.revokeObjectURL(url); void lock?.release() })
  return { a, seek, setRange(f: number, t: number) { range = [f, t]; seek(f) }, swap: (b: Blob, offset: number) => load(b, offset, time()) }
}
export type Player = ReturnType<typeof player>
const SPEEDS = [0.5, 0.6, 0.75, 0.9, 1]
export const speedField = (r: number) => field('Speed', choices('speed', 'Speed', SPEEDS.map(x => [String(x), `${x * 100}%`]), String(r)))
/** Connects the bottom Play button and the speed choices. */
export function wirePlayer({ a }: Player, speed: number) {
  const b = $('#go'), rate = (r: number) => { a.defaultPlaybackRate = r; a.playbackRate = r }
  rate(speed); onChoice('speed', v => rate(+v))
  b.onclick = () => { if (a.paused) void a.play().catch(() => { b.textContent = 'This file will not play' }); else a.pause() }
  a.onplay = () => (b.textContent = 'Pause'); a.onpause = () => (b.textContent = 'Play')
}
