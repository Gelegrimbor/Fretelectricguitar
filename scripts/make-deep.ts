/** Makes test songs with moving bass lines for bench-deep: node make-deep.mjs outdir */
import fs from 'node:fs'
import { type Chord, type Quality } from '../src/theory'
import { render } from '../test/synth'
const progs: [string, [number, Quality, number][], number, boolean][] = [
  ['walk', [[2, 'm', 2], [10, '', 10], [7, '', 11], [9, '', 1]], 100, true], ['descend', [[0, '', 0], [7, '', 11], [9, 'm', 9], [0, '', 7], [5, '', 5], [0, '', 4], [2, 'm', 2], [7, '', 7]], 92, false],
  ['roots', [[4, 'm', 4], [0, '', 0], [7, '', 7], [2, '', 2]], 120, true], ['power', [[4, '5', 4], [7, '5', 7], [9, '5', 9], [0, '5', 0]], 140, true],
  ['sus', [[2, 'sus4', 2], [2, '', 2], [9, 'sus4', 9], [9, '', 9], [7, 'sus2', 7], [7, '', 7]], 100, false],
  ['pedal', [[9, 'm', 9], [5, '', 9], [0, '', 7], [7, '', 7]], 110, false], ['thirds', [[7, '', 7], [2, '', 6], [4, 'm', 4], [2, '', 2], [0, '', 0], [7, '', 11], [9, 'm', 9], [2, '', 2]], 84, false],
]
progs.forEach(([name, pr, bpm, distort], n) => {
  const beats = pr.flatMap(c => Array(name === 'walk' || name === 'thirds' ? 2 : 4).fill(c) as typeof pr), song = Array.from({ length: Math.ceil(40 * bpm / 60 / beats.length) }, () => beats).flat()
  const o = { bpm, drums: true, bass: true, distort, melody: n % 2 === 0, bassNotes: song.map(b => b[2]) }, ch = song.map(([root, q]): Chord => ({ root, q })), d = `${process.argv[2]}/${name}`
  const save = (f: string, x: Float32Array) => fs.writeFileSync(`${d}/${f}`, Buffer.from(x.buffer)); fs.mkdirSync(d, { recursive: true }); save('mix.f32', render(ch, o, n + 50))
  // The separator does not recognise these made-up instruments, so the true parts are saved in its format: this tests what is done with the parts, not the separating.
  const parts = (['bass', 'other', 'guitar'] as const).map(only => render(ch, { ...o, only }, n + 50)), st = new Float32Array(parts[0].length * 6)
  parts.forEach((x, p) => x.forEach((v, i) => { st[p * x.length * 2 + 2 * i] = v; st[p * x.length * 2 + 2 * i + 1] = (v + (x[i + 1] ?? 0)) / 2 })); save('stems.f32', st)
  fs.writeFileSync(d + '/truth.json', JSON.stringify(song.map(([r, q, b], i) => [0.1 + i * 60 / bpm, 0.1 + (i + 1) * 60 / bpm, `${r}:${q}`, b])))
})
