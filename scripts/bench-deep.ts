/** Compares normal and deep listening. Each folder has mix.f32 (22 kHz mono), stems.f32 (44.1 kHz bass, other, guitar) and truth.json ([start, end, "root:type", bass]). */
import fs from 'node:fs'
import { halfRate } from '../src/resample'
import { analyze, TUNE } from '../src/dsp'
import { beatProbs, chordProbs } from '../src/neural'
import { chordId, simplify } from '../src/theory'
import { run } from './node-run'
const read = (f: string) => { const b = fs.readFileSync(f); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) }
const base = { ...TUNE }, set = []
for (const d of process.argv[2].split(',')) {
  const mix = read(d + '/mix.f32'), st = read(d + '/stems.f32'), n = st.length / 3, [bass, other, guitar] = [0, 1, 2].map(i => halfRate(st.subarray(i * n, (i + 1) * n)))
  set.push({ d, mix, parts: { bass, other, guitar }, truth: JSON.parse(fs.readFileSync(d + '/truth.json', 'utf8')) as [number, number, string, number][], b: await beatProbs(mix, run), pm: await chordProbs(mix, run) })
}
for (const a of process.argv.slice(3)) {
  const o = JSON.parse(a.replace(/^\w+/, '')), kind = /^\w+/.exec(a)![0]; Object.assign(TUNE, base, o); const all = [0, 0, 0, 0], each: string[] = []
  for (const s of set) {
    const r = analyze(s.mix, undefined, s.pm, s.b, kind === 'mix' ? undefined : s.parts), t = [0, 0, 0, 0]
    for (const [f, e, want, bn] of s.truth) for (let x = f + 0.05; x < e; x += 0.1) { let k = r.beats.findIndex(b => b > x); k = Math.max(0, (k < 0 ? r.beats.length : k) - 1); const c = r.chords[k], w = want.split(':'); t[0]++; t[1] += +(c?.root === +w[0]); t[2] += +(chordId(simplify(c)) === chordId(simplify({ root: +w[0], q: w[1] as '' }))); t[3] += +(r.bass?.[k] === bn) }
    t.forEach((v, i) => (all[i] += v)); each.push(t.slice(1).map(v => Math.round(100 * v / t[0])).join('/'))
  }
  console.log(a.padEnd(34), 'root/triad/bass', all.slice(1).map(v => Math.round(100 * v / all[0])).join('/'), ' ', each.join(' '))
}
