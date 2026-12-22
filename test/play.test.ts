import { describe, expect, it } from 'vitest'
import { checkStrum, detectPitch, RATE } from '../src/dsp'
import { toTab, TUNINGS } from '../src/tab'
import { type Chord, INTERVALS, OPEN, QUALITIES, bestCapo, mod, nameFromFile, shapes } from '../src/theory'
import { render } from './synth'

describe('chord shapes', () => {
  it('every shape contains only notes of its chord, including the root', () => {
    for (const q of QUALITIES) for (let root = 0; root < 12; root++) for (const s of shapes({ root, q })) {
      const pcs = s.f.flatMap((f, i) => (f < 0 ? [] : [mod(OPEN[i] + f - root)]))
      expect(pcs.every(p => INTERVALS[q].includes(p)), `${root}${q} ${s.f}`).toBe(true)
      expect(pcs).toContain(0)
    }
  })
  it('capo turns F Bb C into easy shapes', () => expect(bestCapo([5, 10, 0].map(root => ({ root, q: '' as const })))).toBeGreaterThan(0))
})
describe('listening to the player', () => {
  const em: Chord = { root: 4, q: 'm' }, x = render(Array(2).fill(em), { bpm: 40 }).slice(6000, 6000 + 8192), midi = [40, 47, 52, 55, 59, 64]
  it('accepts the right chord', () => { const r = checkStrum(x, em, midi)!; expect(r.rootOk).toBe(true); expect(r.fit).toBeGreaterThan(0.82) })
  it('rejects a wrong chord', () => expect(checkStrum(x, { root: 9, q: '' }, midi)!.rootOk).toBe(false))
  it.each([36, 38, ...OPEN])('tunes string %i within 3 cents', m => {
    const f = 440 * 2 ** ((m - 69) / 12), t = Float32Array.from({ length: 4096 }, (_, i) => 0.2 * Math.sin(2 * Math.PI * f * i / RATE) + 0.15 * Math.sin(4 * Math.PI * f * i / RATE))
    expect(Math.abs(detectPitch(t)! - m)).toBeLessThan(0.03)
  })
})
describe('tab', () => {
  const note = (t: number, midi: number) => ({ t, d: 0.2, midi, amp: 0.6 })
  it('plays the right pitches and stays in one hand position', () => {
    const run = [45, 48, 50, 52, 55, 57, 60], tab = toTab(run.map((m, i) => note(i * 0.2, m)), TUNINGS.Standard)
    expect(tab.map(p => OPEN[p.pos[0].s] + p.pos[0].f)).toEqual(run)
    const fr = tab.map(p => p.pos[0].f).filter(Boolean); expect(Math.max(...fr) - Math.min(...fr)).toBeLessThanOrEqual(4)
  })
  it('copes with nothing playable', () => { expect(toTab([], OPEN)).toEqual([]); expect(toTab([note(0, 30)], OPEN)).toEqual([]) })
})

it.each([
  ['ba42f97f-Chris_Christodoulou_-_The_Rain_Previously_Known_as_Purple.mp3', 'Chris Christodoulou', 'The Rain Previously Known as Purple'],
  ['03 Some Band - A - B.flac', 'Some Band', 'A - B'], ['Riff idea.m4a', '', 'Riff idea'],
])('reads %s', (f, artist, title) => expect(nameFromFile(f)).toEqual({ artist, title }))
