/** Scores chord detection on GuitarSet (real playing, CC-BY 4.0). Usage: node bench-real.mjs <folder> '<settings json>'... */
import fs from 'node:fs'
import { analyze, TUNE } from '../src/dsp'
import { beatProbs, chordProbs } from '../src/neural'
import { run } from './node-run'
const FAM: Record<string, string> = { min: 'm', min6: 'm', min7: 'm', min9: 'm', maj: 'M', maj6: 'M', maj7: 'M', 7: 'M', 9: 'M', sus2: 'S', sus4: 'S', hdim7: 'd', dim: 'd' }
const MINE: Record<string, string> = { '': 'M', 7: 'M', maj7: 'M', m: 'm', m7: 'm', sus2: 'S', sus4: 'S', dim: 'd', 5: '5' }, R = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const [dir, ...args] = process.argv.slice(2), read = (p: string) => { const b = fs.readFileSync(p); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) }
const base = { ...TUNE }, set = []
for (const m of JSON.parse(fs.readFileSync(dir + '/meta.json', 'utf8'))) { const x = read(`${dir}/${m.track_id}.f32`); set.push({ m, x, p: await chordProbs(x, run), b: await beatProbs(x, run) }) }
for (const a of ['old', ...(args.length ? args : ['{}'])]) {
  Object.assign(TUNE, base, a === 'old' ? {} : JSON.parse(a.replace(/^deep/, ''))); let n = 0, root = 0, fam = 0, five = 0, bf = 0
  for (const { m, x, p, b } of set) {
    const r = analyze(x, undefined, a === 'old' ? undefined : p, a === 'old' ? undefined : b, a.startsWith('deep') ? { bass: new Float32Array(x.length), other: new Float32Array(x.length), guitar: x } : undefined)
    bf += r.beats.filter(b => m.beats_s.some((t: number) => Math.abs(t - b) < 0.07)).length * 2 / (r.beats.length + m.beats_s.length) / set.length
    for (let t = 0; t < r.duration; t += 0.05) {
      const g = m.chords.find((c: { onset_s: number; offset_s: number }) => c.onset_s <= t && t < c.offset_s); if (!g) continue
      const [gr, gq] = g.label.split(':'); let k = r.beats.findIndex(b => b > t); k = Math.max(0, (k < 0 ? r.beats.length : k) - 1); const h = r.chords[k]
      n++; if (h && R[h.root] === gr) { root++; if (MINE[h.q] === FAM[gq.split('/')[0].split('(')[0]]) fam++ } if (h?.q === '5') five++
    }
  }
  console.log(a.padEnd(48), 'root', (100 * root / n).toFixed(1), 'type family', (100 * fam / n).toFixed(1), 'called power chord', (100 * five / n).toFixed(1), 'beats', (100 * bf).toFixed(0))
}
