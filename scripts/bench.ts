/** Scores detector settings over random songs. Run: npm run bench -- '{"change":0.15}' '{"bare":0.4}' */
import { analyze, TUNE } from '../src/dsp'
import { type Chord, type Quality, same, simplify } from '../src/theory'
import { beatProbs, chordProbs } from '../src/neural'
import { render } from '../test/synth'
import { run } from './node-run'

const COUNT = 24
function songs() {
  let s = 12345
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647), pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)]
  return Array.from({ length: COUNT }, (_, n) => {
    const style = ['pop', 'rock', 'jazz', 'prog'][n % 4], home = Math.floor(rnd() * 12), minor = rnd() < 0.5
    const deg: [number, Quality, Quality][] = minor ? [[0, 'm', 'm7'], [3, '', 'maj7'], [5, 'm', 'm7'], [7, 'm', 'm7'], [8, '', 'maj7'], [10, '', '7']] : [[0, '', 'maj7'], [2, 'm', 'm7'], [4, 'm', 'm7'], [5, '', 'maj7'], [7, '', '7'], [9, 'm', 'm7']]
    const chord = (d: [number, Quality, Quality]): Chord => ({ root: (home + d[0]) % 12, q: style === 'rock' ? '5' : style === 'jazz' ? d[2] : style === 'prog' ? pick([d[1], d[2], d[2], d[1] === '' ? 'sus2' : d[1]] as Quality[]) : d[1] })
    const bar = Array.from({ length: 8 }, (_, i) => chord(i === 0 ? deg[0] : pick(deg)))
    const beats = [...bar, ...bar, ...bar].flatMap(c => Array(rnd() < 0.2 ? 2 : 4).fill(c) as Chord[])
    return { style, beats, seed: n + 1, o: { bpm: 80 + Math.floor(rnd() * 70), drums: rnd() < 0.8, bass: rnd() < 0.85, melody: rnd() < 0.6, distort: style === 'rock' || rnd() < 0.25, detune: rnd() < 0.3 ? rnd() * 0.6 - 0.3 : 0 } }
  })
}
const base = { ...TUNE }, set = []
for (const s of songs()) { const x = render(s.beats, s.o, s.seed); set.push({ ...s, x, p: await chordProbs(x, run), b: await beatProbs(x, run) }) }
const args = process.argv.slice(2)
for (const a of args.length ? args : ['{}']) {
  Object.assign(TUNE, base, JSON.parse(a))
  const t: Record<string, number[]> = {}
  for (const s of set) {
    const r = analyze(s.x, undefined, s.p, s.b)
    s.beats.forEach((c, i) => {
      const at = 0.1 + (i + 0.5) * 60 / s.o.bpm; let k = r.beats.findIndex(b => b > at); k = (k < 0 ? r.beats.length : k) - 1
      const g = r.chords[Math.max(0, k)], v = [g?.root === c!.root, same(simplify(g), simplify(c)), same(g, c)]
      for (const key of [s.style, 'ALL']) { const e = (t[key] ??= [0, 0, 0, 0]); v.forEach((ok, j) => (e[j] += +ok)); e[3]++ }
    })
  }
  console.log(a.padEnd(46), Object.entries(t).sort().map(([k, e]) => `${k} ${e.slice(0, 3).map(n => Math.round(100 * n / e[3])).join('/')}`).join('  '))
}
