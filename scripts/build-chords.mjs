// Trims chords-db (MIT) down to the chord qualities the detector can output.
import fs from 'node:fs'
const db = JSON.parse(fs.readFileSync(new URL('../node_modules/@tombatossals/chords-db/lib/guitar.json', import.meta.url)))
const keys = ['C','Csharp','D','Eb','E','F','Fsharp','G','Ab','A','Bb','B']
const map = { '': 'major', m: 'minor', 7: '7', maj7: 'maj7', m7: 'm7', sus2: 'sus2', sus4: 'sus4', dim: 'dim' }
const tones = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], sus2: [0, 2, 7], sus4: [0, 5, 7], dim: [0, 3, 6] }
const open = [40, 45, 50, 55, 59, 64]
// The database has a few mistakes. Keep only shapes whose every note belongs to the chord.
const valid = (f, pc, q) => { const n = f.flatMap((x, i) => (x < 0 ? [] : [(open[i] + x - pc) % 12])); return n.every(x => tones[q].includes(x)) && n.includes(0) }
const out = {}
keys.forEach((k, pc) => {
  for (const [q, suffix] of Object.entries(map)) {
    const e = db.chords[k].find(c => c.suffix === suffix)
    if (!e) throw new Error(`missing ${k} ${suffix}`)
    out[`${pc}:${q}`] = e.positions.map(p => ({ f: p.frets.map(f => (f > 0 ? f + p.baseFret - 1 : f)), g: p.fingers })).filter(p => valid(p.f, pc, q) || console.log('dropped', k, suffix, p.f.join(',')))
    if (!out[`${pc}:${q}`].length) throw new Error(`no valid shape for ${k} ${suffix}`)
  }
})
fs.writeFileSync(new URL('../src/chords.json', import.meta.url), JSON.stringify(out))
