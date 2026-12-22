/** Beat tracking score on GuitarSet. "any" also accepts double, half and off-beat tapping. */
import fs from 'node:fs'
import { type BeatProbs, trackBeats, TUNE } from '../src/dsp'
import { beatProbs } from '../src/neural'
import { run } from './node-run'
const sets = process.argv[2].split(',').flatMap(d => JSON.parse(fs.readFileSync(d + '/meta.json', 'utf8')).map((m: any) => { const b = fs.readFileSync(`${d}/${m.track_id}.f32`); return { m, x: new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) } })), base = { ...TUNE }
const F = (a: number[], b: number[]) => a.filter(t => b.some(u => Math.abs(t - u) < 0.07)).length * 2 / (a.length + b.length)
const P: BeatProbs[] = []
for (const s of sets) P.push(await beatProbs(s.x, run))
for (const [own, a] of process.argv.slice(3).flatMap(a => [[true, a], [false, a]] as [boolean, string][])) {
  Object.assign(TUNE, base, JSON.parse(a)); let f = 0, any = 0, off = 0; const bp: string[] = []
  for (const [i, { m, x }] of sets.entries()) {
    const r = trackBeats(x, own ? undefined : P[i]), g = m.beats_s as number[], mid = g.slice(1).map((t, i) => (t + g[i]) / 2), s = F(r.beats, g)
    f += s; any += Math.max(s, F(r.beats, [...g, ...mid].sort((p, q) => p - q)), F(r.beats, mid), F(r.beats, g.filter((_, i) => i % 2)), F(r.beats, g.filter((_, i) => i % 2 === 0)))
    const d = r.beats.map(b => g.reduce((q, t) => Math.abs(b - t) < Math.abs(q) ? b - t : q, 9)).sort((p, q) => p - q); off += d[d.length >> 1]; bp.push(`${r.bpm.toFixed(0)}/${Math.round(m.tempo_bpm)}`)
  }
  console.log(own ? 'own  ' : 'model', a.padEnd(24), 'F', (100 * f / sets.length).toFixed(0), 'any', (100 * any / sets.length).toFixed(0), 'offset ms', (1000 * off / sets.length).toFixed(0), bp.join(' '))
}
