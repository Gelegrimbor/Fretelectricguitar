import { OPEN } from './theory'
export type Note = { t: number; d: number; midi: number; amp: number }
export type Placed = { t: number; pos: { s: number; f: number }[] } // s: 0 = low E
export const TUNINGS: Record<string, number[]> = {
  Standard: OPEN, 'Eb standard': OPEN.map(n => n - 1), 'Drop D': [38, ...OPEN.slice(1)], 'D standard': OPEN.map(n => n - 2),
  'Drop C': [36, ...OPEN.slice(1).map(n => n - 2)], 'C standard': OPEN.map(n => n - 4),
}
/** Highest tuning that can still reach the lowest notes heard. */
export function guessTuning(notes: Note[]) {
  const low = Math.min(64, ...notes.filter(n => n.amp > 0.35).map(n => n.midi))
  return Object.keys(TUNINGS).find(k => TUNINGS[k][0] <= low) ?? 'C standard'
}
/** Put notes on the neck with the least hand movement (shortest path over possible hand positions). */
export function toTab(notes: Note[], tuning: number[]): Placed[] {
  const groups: Note[][] = []
  const last = new Map<number, number>()
  for (const n of [...notes].sort((a, b) => a.t - b.t)) {
    // Out of reach, or the same note reported twice in a blink: leave it out.
    const again = n.t - (last.get(n.midi) ?? -9) < 0.09; last.set(n.midi, n.t)
    if (again || n.midi < tuning[0]) continue
    const g = groups[groups.length - 1]
    if (g && n.t - g[0].t < 0.05) g.push(n); else groups.push([n])
  }
  type Opt = { pos: { s: number; f: number }[]; hand: number; own: number }
  const options = groups.map(g => {
    const uniq = [...new Map(g.sort((a, b) => b.amp - a.amp).map(n => [n.midi, n])).values()].slice(0, 4).map(n => n.midi)
    const all: Opt[] = []
    const go = (i: number, pos: Opt['pos']) => {
      if (i === uniq.length) {
        if (!pos.length) return
        const fr = pos.map(p => p.f).filter(f => f > 0), lo = fr.length ? Math.min(...fr) : 0, span = fr.length ? Math.max(...fr) - lo : 0
        all.push({ pos: [...pos], hand: lo, own: (span > 3 ? (span - 3) * 5 : 0) + lo * 0.12 + (uniq.length - pos.length) * 12 }); return
      }
      go(i + 1, pos) // unreachable notes may be dropped, at a price
      tuning.forEach((o, s) => { const f = uniq[i] - o; if (f >= 0 && f <= 19 && !pos.some(p => p.s === s)) { pos.push({ s, f }); go(i + 1, pos); pos.pop() } })
    }
    go(0, [])
    return { t: g[0].t, all: all.sort((a, b) => a.own - b.own).slice(0, 24) }
  }).filter(g => g.all.length)
  if (!options.length) return []
  let cost: number[] = []; const back: number[][] = []
  options.forEach((g, i) => {
    back.push([])
    cost = g.all.map((o, k) => {
      if (!i) return o.own
      let best = Infinity
      options[i - 1].all.forEach((q, j) => { const c = cost[j] + (o.hand && q.hand ? Math.abs(o.hand - q.hand) : 0); if (c < best) { best = c; back[i][k] = j } })
      return best + o.own
    })
  })
  const out: Placed[] = []
  let k = cost.indexOf(Math.min(...cost))
  for (let i = options.length - 1; i >= 0; i--) { out.unshift({ t: options[i].t, pos: options[i].all[k].pos }); k = back[i][k] }
  return out
}
