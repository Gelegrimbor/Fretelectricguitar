import { type Shape, barre, OPEN, noteName } from './theory'
import type { Placed } from './tab'
export const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const F = ['', 'var(--f1)', 'var(--f2)', 'var(--f3)', 'var(--f4)']
/** Chord box: strings run top to bottom, thickest on the left, like holding the guitar up facing you. */
export function chordBox(s: Shape, label: string, big = true) {
  const pressed = s.f.filter(f => f > 0), hi = Math.max(0, ...pressed), lo = Math.min(...pressed, 99)
  const base = hi <= 4 ? 1 : lo, rows = Math.max(4, hi - base + 1), X = (i: number) => 40 + i * 32, Y = (r: number) => 40 + r * 40, h = Y(rows)
  let o = ''
  for (let i = 0; i < 6; i++) o += `<line x1="${X(i)}" y1="40" x2="${X(i)}" y2="${h}" stroke="#8fa39a" stroke-width="${3 - i * 0.4}"/>`
  for (let r = 0; r <= rows; r++) o += `<line x1="40" y1="${Y(r)}" x2="200" y2="${Y(r)}" stroke="${r || base > 1 ? '#4a6158' : 'var(--ink)'}" stroke-width="${r || base > 1 ? 2 : 6}"/>`
  for (let r = 0; r < rows; r++) o += `<text x="22" y="${Y(r) + 25}" fill="var(--dim)" font-size="14" text-anchor="middle">${base + r}</text>`
  const b = barre(s)
  if (b) o += `<rect x="${X(b.from) - 13}" y="${Y(b.fret - base) + 7}" width="${X(b.to) - X(b.from) + 26}" height="26" rx="13" fill="${F[b.finger]}"/>`
  s.f.forEach((f, i) => {
    if (f <= 0) { o += `<text x="${X(i)}" y="28" fill="${f ? 'var(--hot)' : 'var(--ok)'}" font-size="18" font-weight="600" text-anchor="middle">${f ? '×' : '○'}</text>`; return }
    const y = Y(f - base) + 20
    o += `<circle cx="${X(i)}" cy="${y}" r="13" fill="${F[s.g[i]] || 'var(--ink)'}"/><text x="${X(i)}" y="${y + 5}" font-size="15" font-weight="700" fill="#0f1a17" text-anchor="middle">${s.g[i] || ''}</text>`
  })
  if (big) s.f.forEach((f, i) => (o += `<text x="${X(i)}" y="${h + 22}" fill="var(--dim)" font-size="13" text-anchor="middle">${f < 0 ? '' : noteName(OPEN[i] + f)}</text>`))
  return `<svg class="box" viewBox="0 0 220 ${h + (big ? 30 : 8)}" role="img" aria-label="${esc(label)}">${o}</svg>`
}
export const TAB_PX = 150
export function tabSvg(notes: Placed[], tuning: number[], from: number, to: number, beats: { t: number; bar: boolean }[]) {
  const X = (t: number) => 44 + (t - from) * TAB_PX, Y = (s: number) => 22 + (5 - s) * 22, w = X(to) + 20
  let o = ''
  for (let s = 0; s < 6; s++) o += `<line x1="30" y1="${Y(s)}" x2="${w}" y2="${Y(s)}" stroke="#4a6158"/><text x="14" y="${Y(s) + 5}" font-size="13" fill="var(--dim)" text-anchor="middle">${noteName(tuning[s])}</text>`
  for (const { t: b, bar } of beats) if (b >= from && b < to) o += `<line x1="${X(b)}" y1="${bar ? 14 : 142}" x2="${X(b)}" y2="150" stroke="var(--line)" stroke-width="2"/>`
  for (const n of notes) for (const p of n.pos) o += `<rect x="${X(n.t) - 10}" y="${Y(p.s) - 9}" width="20" height="18" rx="5" fill="var(--card)"/><text x="${X(n.t)}" y="${Y(p.s) + 5}" font-size="15" font-weight="700" fill="var(--ink)" text-anchor="middle">${p.f}</text>`
  return `<svg width="${w}" height="158" role="img" aria-label="Guitar tab">${o}<line id="cur" x1="0" x2="0" y1="6" y2="150" stroke="var(--hot)" stroke-width="3"/></svg>`
}
