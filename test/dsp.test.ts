import { describe, expect, it } from 'vitest'
import { analyze } from '../src/dsp'
import { type Chord, type Quality, same, simplify } from '../src/theory'
import { type Opts, render } from './synth'
const N = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const parse = (s: string): Chord => { const m = /^([A-G]#?)(.*)$/.exec(s)!; return { root: N.indexOf(m[1]), q: m[2] as Quality } }
const song = (prog: string, beats: number, reps: number) => Array.from({ length: reps }, () => prog.split(' ').flatMap(c => Array(beats).fill(parse(c)) as Chord[])).flat()

const cases: [string, string, number, number, Opts, number, number][] = [
  // Floors sit just under today's results so a regression fails. Exact 7th types are a known weak spot.
  // name, progression, beats per chord, repeats, mix, min exact, min root
  ['acoustic pop', 'G D Em C', 4, 6, { bpm: 100 }, 0.9, 0.95],
  ['full band', 'Am F C G', 4, 6, { bpm: 120, drums: true, bass: true, melody: true }, 0.95, 0.95],
  ['fast changes', 'D A Bm G', 2, 10, { bpm: 92, drums: true, bass: true }, 0.9, 0.95],
  ['distorted power chords', 'E5 G5 A5 C5', 4, 6, { bpm: 140, drums: true, bass: true, distort: true }, 0.75, 0.95],
  ['sevenths', 'Cmaj7 Am7 Dm7 G7', 4, 6, { bpm: 84, bass: true }, 0.4, 0.95],
  // Modelled on a real prog track: chords sharing most notes, told apart by the bass, under a loud kick.
  ['shared notes, moving bass', 'Cm7 G#maj7 A#sus4 Cm7 Gm7 Cm7 Fsus2 G#maj7', 4, 4, { bpm: 129, drums: true, bass: true, melody: true, distort: true }, 0.8, 0.95],
  ['off concert pitch', 'C#m A E B', 4, 6, { bpm: 110, drums: true, bass: true, detune: 0.3 }, 0.9, 0.95],
]
const keyOf = (prog: string) => { const r = analyze(render(song(prog, 4, 5), { bpm: 120, bass: true, drums: true })).key; return N[r.root] + (r.minor ? 'm' : '') }
describe('key', () => {
  it.concurrent.each([['Cm7 Cm7 Cm7 Gm7 Cm7 Cm7 Fsus2 A#', 'Cm'], ['G D Em C', 'G'], ['Am F G Am', 'Am'], ['D A Bm G', 'D'], ['Em C G D Em Em', 'Em']])('%s is in %s', async (p, k) => expect(keyOf(p)).toBe(k))
})
describe('analyze', () => {
  it.concurrent.each(cases)('%s', async (name, prog, per, reps, o, minExact, minRoot) => {
    const truth = song(prog, per, reps), r = analyze(render(truth, o))
    let exact = 0, root = 0, triad = 0
    truth.forEach((c, i) => {
      const t = 0.1 + (i + 0.5) * 60 / o.bpm
      let k = r.beats.findIndex(b => b > t); k = (k < 0 ? r.beats.length : k) - 1
      const got = r.chords[Math.max(0, k)]
      if (same(got, c)) exact++; if (got?.root === c!.root) root++; if (same(simplify(got), simplify(c))) triad++
    })
    const n = truth.length
    console.log(`${name}: exact ${(100 * exact / n).toFixed()}% triad ${(100 * triad / n).toFixed()}% root ${(100 * root / n).toFixed()}% bpm ${r.bpm.toFixed(1)}/${o.bpm} tune ${r.tuningCents}c`)
    expect(Math.min(...[0.5, 1, 2].map(m => Math.abs(r.bpm * m / o.bpm - 1)))).toBeLessThan(0.03)
    expect(root / n).toBeGreaterThanOrEqual(minRoot)
    expect(exact / n).toBeGreaterThanOrEqual(minExact)
  })
  it('survives silence and very short clips', () => {
    expect(analyze(new Float32Array(22050 * 5)).chords.every(c => c === null)).toBe(true)
    expect(() => analyze(new Float32Array(3000))).not.toThrow()
  })
})
