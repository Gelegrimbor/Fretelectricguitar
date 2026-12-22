import { describe, expect, it } from 'vitest'
import { run } from '../scripts/node-run'
import { analyze, findBars } from '../src/dsp'
import { beatProbs, chordProbs } from '../src/neural'
import { type Chord, type Quality, same } from '../src/theory'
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
