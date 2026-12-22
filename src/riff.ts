import type { Note } from './tab'
import { RATE } from './dsp'
/** Note-by-note transcription with Spotify's Basic Pitch, on the phone. Loaded only when asked for. */
export async function transcribe(x: Float32Array, from: number, to: number, onProgress: (p: number) => void): Promise<Note[]> {
  const { BasicPitch, outputToNotesPoly, noteFramesToTime } = await import('@spotify/basic-pitch')
  const bp = new BasicPitch(new URL('model/model.json', document.baseURI).href)
  const frames: number[][] = [], onsets: number[][] = []
  await bp.evaluateModel(x.slice(Math.floor(from * RATE), Math.floor(to * RATE)), (f, o) => { frames.push(...f); onsets.push(...o) }, onProgress)
  return noteFramesToTime(outputToNotesPoly(frames, onsets, 0.5, 0.35, 6, true, 1400, 60))
    .map(n => ({ t: n.startTimeSeconds + from, d: n.durationSeconds, midi: n.pitchMidi, amp: n.amplitude }))
}
