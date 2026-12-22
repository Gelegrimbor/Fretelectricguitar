import { describe, expect, it } from 'vitest'
import { run } from '../scripts/node-run'
import { analyze, bassLine, findBars } from '../src/dsp'
import { beatProbs, chordProbs } from '../src/neural'
import { slash } from '../src/lesson'
import type { Song } from '../src/store'
import { type Chord, type Quality, bassName, bassSpot, chordName, same } from '../src/theory'
import { render } from './synth'

describe('bars', () => {
  const make = (lens: number[], miss: number[] = []) => { const d: number[] = [], at: number[] = []; lens.forEach((n, k) => { at.push(d.length); for (let i = 0; i < n; i++) d.push(i === 0 && !miss.includes(k) ? 0.9 : 0.05) }); return { d, at } }
  it.each([['4/4 with a missed bar start', [4, 4, 4, 4, 4, 4], [2]], ['3/4', Array(8).fill(3), []], ['5/4', Array(8).fill(5), [3]], ['7/4', Array(6).fill(7), []], ['4/4 with one 2/4 bar', [4, 4, 4, 2, 4, 4, 4], []]] as [string, number[], number[]][])('%s', (_, lens, miss) => {
    const { d, at } = make(lens, miss); expect(findBars(d)).toEqual(at)
  })
  it('copes with nothing', () => { expect(findBars([])).toEqual([]); expect(findBars([0.1]).length).toBeLessThanOrEqual(1) })
})
describe('listening models', () => {
  const C = (root: number, q: Quality = ''): Chord => ({ root, q })
  it.each([['pop band', [C(7), C(2), C(4, 'm'), C(0)], { bpm: 104, drums: true, bass: true, melody: true }], ['rock', [C(4, '5'), C(7, '5'), C(9, '5'), C(0, '5')], { bpm: 140, drums: true, bass: true, distort: true }]] as const)('%s', async (_, prog, o) => {
    const truth = Array.from({ length: 5 }, () => prog.flatMap(c => Array(4).fill(c) as Chord[])).flat(), x = render(truth, o)
    const r = analyze(x, undefined, await chordProbs(x, run), await beatProbs(x, run))
    let ok = 0, root = 0
    truth.forEach((c, i) => { const t = 0.1 + (i + 0.5) * 60 / o.bpm; let k = r.beats.findIndex(b => b > t); k = Math.max(0, (k < 0 ? r.beats.length : k) - 1); if (same(r.chords[k], c)) ok++; if (r.chords[k]?.root === c!.root) root++ })
    console.log(_, 'exact', ok / truth.length, 'root', root / truth.length, 'bpm', r.bpm, 'bars', r.bars.slice(0, 6))
    expect(root / truth.length).toBeGreaterThanOrEqual(0.95); expect(ok / truth.length).toBeGreaterThanOrEqual(0.75)
    expect(Math.min(...[0.5, 1, 2].map(m => Math.abs(r.bpm * m / o.bpm - 1)))).toBeLessThan(0.01)
  }, 60000)
})
describe('deep listening', () => {
  const pr: [number, Quality, number][] = [[2, 'm', 2], [10, '', 10], [7, '', 11], [9, '', 1]], per = 4, o = { bpm: 100, drums: true, bass: true, distort: true, melody: true }
  const song = Array.from({ length: 5 }, () => pr.flatMap(c => Array(per).fill(c) as typeof pr)).flat(), chords = song.map(([root, q]): Chord => ({ root, q })), bassNotes = song.map(b => b[2])
  it('hears a climbing bass and names the chords over it', async () => {
    const x = render(chords, { ...o, bassNotes }), part = (only: 'bass' | 'other' | 'guitar') => render(chords, { ...o, bassNotes, only })
    const a = analyze(x, undefined, await chordProbs(x, run), await beatProbs(x, run), { bass: part('bass'), other: part('other'), guitar: part('guitar') })
    let bass = 0, root = 0; const seen = new Set<string>()
    song.forEach(([r, , b], i) => { const t = 0.1 + (i + 0.5) * 0.6; let k = a.beats.findIndex(y => y > t); k = Math.max(0, (k < 0 ? a.beats.length : k) - 1); if (a.bass![k] === b) bass++; if (a.chords[k]?.root === r) root++
      const sl = slash({ analysis: a } as Song, k); if (sl !== null) seen.add(chordName(a.chords[k]) + '/' + bassName(a.chords[k], sl, true)) })
    expect(bass / song.length).toBeGreaterThan(0.9); expect(root / song.length).toBeGreaterThan(0.85); expect([...seen].sort()).toEqual(['A/C#', 'G/B'])
  }, 60000)
  it('ignores a silent bass', () => expect(bassLine(new Float32Array(22050 * 3), [0, 1, 2]).every(b => b.note === null)).toBe(true))
  it('puts bass notes in easy places', () => { expect([10, 11, 1, 2].map(p => bassSpot(p).fret)).toEqual([1, 2, 4, 5]); expect(bassSpot(7)).toEqual({ string: 'low E', fret: 3 }) })
})
