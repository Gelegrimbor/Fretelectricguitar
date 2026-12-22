import data from './chords.json'

export type Quality = '' | 'm' | '7' | 'maj7' | 'm7' | 'sus2' | 'sus4' | 'dim' | '5'
/** root is a pitch class 0-11 (C=0). null means no chord. */
export type Chord = { root: number; q: Quality } | null
/** f: absolute frets low E to high E, -1 muted. g: finger 1-4, 0 none. */
export type Shape = { f: number[]; g: number[] }

export const OPEN = [40, 45, 50, 55, 59, 64]
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
export const QUALITIES: Quality[] = ['', 'm', '7', 'maj7', 'm7', 'sus2', 'sus4', 'dim', '5']
export const INTERVALS: Record<Quality, number[]> = {
  '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10],
  sus2: [0, 2, 7], sus4: [0, 5, 7], dim: [0, 3, 6], '5': [0, 7],
}
const LONG: Record<Quality, string> = {
  '': 'major', m: 'minor', '7': 'dominant 7th', maj7: 'major 7th', m7: 'minor 7th',
  sus2: 'suspended 2nd', sus4: 'suspended 4th', dim: 'diminished', '5': 'power chord',
}
export const mod = (n: number, m = 12) => ((n % m) + m) % m
export type Key = { root: number; minor: boolean }

export function usesFlats(k: Key) {
  return [5, 10, 3, 8, 1].includes(mod(k.root + (k.minor ? 3 : 0)))
}
export const noteName = (pc: number, flats = false) => (flats ? FLAT : SHARP)[mod(pc)]
export const chordName = (c: Chord, flats = false) => (c ? noteName(c.root, flats) + c.q : 'N.C.')
export const chordLong = (c: Chord, flats = false) => (c ? `${noteName(c.root, flats)} ${LONG[c.q]}` : 'No chord')
/** Bass note spelled to match its chord, so A major over its third reads A/C#, not A/Db. */
export function bassName(c: Chord, pc: number, flats = false) {
  const i = c ? mod(pc - c.root) : 0
  if (c && c.q !== 'm' && c.q !== 'm7' && (i === 4 || i === 11) && [2, 4, 9, 11, 7].includes(c.root)) return noteName(pc)
  if (c && i === 3 && [0, 5, 7, 10].includes(c.root)) return noteName(pc, true)
  return noteName(pc, flats)
}
/** Easiest place to play a bass note: string number and fret. */
export function bassSpot(pc: number) { const e = mod(pc - 4), a = mod(pc - 9); return a <= e ? { string: 'A', fret: a } : { string: 'low E', fret: e } }
export const same = (a: Chord, b: Chord) => (!a || !b ? a === b : a.root === b.root && a.q === b.q)
export const chordId = (c: Chord) => (c ? `${c.root}:${c.q}` : 'N')
export const transpose = (c: Chord, n: number): Chord => (c ? { root: mod(c.root + n), q: c.q } : null)

/** Drop colour notes: 7ths and sus chords become the plain triad underneath. */
export function simplify(c: Chord): Chord {
  if (!c) return c
  const q: Partial<Record<Quality, Quality>> = { '7': '', maj7: '', m7: 'm', sus2: '', sus4: '' }
  return { root: c.root, q: q[c.q] ?? c.q }
}

export function shapes(c: Chord): Shape[] {
  if (!c) return []
  if (c.q !== '5') return (data as Record<string, Shape[]>)[chordId(c)]
  const e = mod(c.root - 4), a = mod(c.root - 9)
  const onE: Shape = e === 0 ? { f: [0, 2, 2, -1, -1, -1], g: [0, 1, 2, 0, 0, 0] } : { f: [e, e + 2, e + 2, -1, -1, -1], g: [1, 3, 4, 0, 0, 0] }
  const onA: Shape = a === 0 ? { f: [-1, 0, 2, 2, -1, -1], g: [0, 0, 1, 2, 0, 0] } : { f: [-1, a, a + 2, a + 2, -1, -1], g: [0, 1, 3, 4, 0, 0] }
  return a < e ? [onA, onE] : [onE, onA]
}

/** Finger that lies flat over several strings, if any. */
export function barre(s: Shape) {
  for (let g = 1; g <= 4; g++) {
    const on = s.g.map((x, i) => (x === g ? i : -1)).filter(i => i >= 0)
    if (on.length > 1 && on.every(i => s.f[i] === s.f[on[0]])) return { finger: g, fret: s.f[on[0]], from: on[0], to: on[on.length - 1] }
  }
  return null
}

/** Rough difficulty, 1 (easy open chord) to 5 (stretchy barre). */
export function difficulty(c: Chord) {
  if (!c) return 0
  const s = shapes(c)[0], b = barre(s), pressed = s.f.filter(f => f > 0)
  const fingers = new Set(s.g.filter(Boolean)).size
  const span = Math.max(...pressed) - Math.min(...pressed)
  return Math.min(5, 1 + (b ? (b.to - b.from > 2 ? 2 : 1) : 0) + (fingers >= 4 ? 1 : 0) + (span >= 3 ? 1 : 0))
}

const FINGER = ['', 'Index', 'Middle', 'Ring', 'Pinky']
const STRING = ['6th (thickest, low E)', '5th (A)', '4th (D)', '3rd (G)', '2nd (B)', '1st (thinnest, high E)']
export function placementSteps(s: Shape): string[] {
  const out: string[] = [], b = barre(s)
  for (let g = 1; g <= 4; g++) {
    if (b?.finger === g) {
      out.push(`${FINGER[g]} finger: lay it flat across the ${STRING[b.from]} to ${STRING[b.to]} strings at fret ${b.fret}. Roll it slightly onto its bony side.`)
      continue
    }
    s.g.forEach((x, i) => { if (x === g) out.push(`${FINGER[g]} finger: ${STRING[i]} string, fret ${s.f[i]}. Press just behind the metal fret.`) })
  }
  const open = s.f.flatMap((f, i) => (f === 0 ? [6 - i] : [])), mute = s.f.flatMap((f, i) => (f < 0 ? [6 - i] : []))
  if (open.length) out.push(`Let string${open.length > 1 ? 's' : ''} ${open.join(', ')} ring open.`)
  if (mute.length) out.push(`Do not play string${mute.length > 1 ? 's' : ''} ${mute.join(', ')}. Touch lightly to keep quiet.`)
  return out
}

/** Capo fret (0-5) giving the easiest shapes, weighted by how long each chord is played. */
export function bestCapo(chords: Chord[]) {
  const cost = (capo: number) => chords.reduce((t, c) => t + (c ? difficulty(transpose(c, -capo)) - 1 : 0), 0) / Math.max(1, chords.length)
  let best = 0
  // A capo must earn its place: every fret up costs a little.
  for (let k = 1; k <= 5; k++) if (cost(k) + k * 0.05 + 0.15 < cost(best) + (best ? best * 0.05 + 0.15 : 0)) best = k
  return best
}

/** "12_Some_Artist_-_Song_Name.mp3" to artist and title. */
export function nameFromFile(file: string) {
  const clean = file.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/^[0-9a-f]{8}-(?=\D)/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  const [a, ...rest] = clean.split(' - ')
  return rest.length ? { artist: a.replace(/^\d{1,3}[. ]+(?=\D)/, '').trim(), title: rest.join(' - ').trim() } : { artist: '', title: clean }
}
