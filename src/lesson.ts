import type { Song } from './store'
import { type Chord, type Key, bestCapo, chordId, difficulty, mod, same, simplify, transpose } from './theory'

/** Diminished chords have a different fifth, so a power chord would clash. */
const powered = (c: Chord): Chord => (c && c.q !== 'dim' ? { root: c.root, q: '5' } : c)

/** What the player should actually finger, after easy mode and capo. */
export function playing(s: Song) {
  const heard = s.analysis.chords, base = s.mode === 'easy' ? heard.map(simplify) : s.mode === 'power' ? heard.map(powered) : heard, capo = s.mode === 'easy' ? bestCapo(base) : 0
  const k = s.analysis.key, key: Key = { root: (k.root - capo + 12) % 12, minor: k.minor }
  return { capo, key, chords: base.map(c => transpose(c, -capo)) }
}
/** The bass note to show under a beat's chord: only when it is the chord's third or seventh, and nothing else is heard under the chord or it holds for two beats. */
export function slash(s: Song, i: number): number | null {
  const a = s.analysis, c = a.chords[i]; let k = i
  // An unclear beat borrows the bass note from just before it, within the same chord.
  while (k > 0 && a.bass?.[k] === null && same(a.chords[k - 1], c)) k--
  const b = a.bass?.[k]; if (!c || b === null || b === undefined) return null
  const iv = mod(b - c.root), third = c.q === 'm' || c.q === 'm7' || c.q === 'dim' ? iv === 3 : c.q === '5' || c.q.startsWith('sus') ? false : iv === 4
  if (!third && !(iv === 10 && (c.q === '7' || c.q === 'm7')) && !(iv === 11 && c.q === 'maj7')) return null
  const held = (k: number) => a.bass?.[k] === b && same(a.chords[k], c)
  if (held(k - 1) || held(k + 1)) return b
  let from = i, to = i; while (from > 0 && same(a.chords[from - 1], c)) from--; while (to < a.chords.length - 1 && same(a.chords[to + 1], c)) to++
  return a.bass!.slice(from, to + 1).every(n => n === null || n === b) ? b : null
}
export type Step = { id: string; kind: 'tune' | 'chord' | 'change' | 'strum' | 'part' | 'riff' | 'song'; title: string; why: string; href: string; chord?: Chord }
export type Stage = { title: string; steps: Step[] }

export function chordStats(chords: Chord[]) {
  const m = new Map<string, { chord: Chord; beats: number }>()
  for (const c of chords) if (c) { const k = chordId(c), e = m.get(k) ?? { chord: c, beats: 0 }; e.beats++; m.set(k, e) }
  return [...m.values()].sort((a, b) => b.beats - a.beats)
}
/** Chords worth drilling: the ones covering 95% of the song, at most 8. The rest are met in the sections. */
export function coreChords(chords: Chord[]) {
  const st = chordStats(chords), total = st.reduce((t, s) => t + s.beats, 0); let seen = 0
  return st.filter(s => { const need = seen < total * 0.95; seen += s.beats; return need }).slice(0, 8)
}
export function plan(s: Song, name: (c: Chord) => string): Stage[] {
  const { chords } = playing(s), core = coreChords(chords), base = `#/song/${s.id}`, ids = new Set(core.map(c => chordId(c.chord)))
  const pairs = new Map<string, { a: Chord; b: Chord; n: number }>()
  chords.forEach((c, i) => {
    const p = chords[i - 1]; if (!i || same(c, p) || !ids.has(chordId(c)) || !ids.has(chordId(p))) return
    const [a, b] = [p!, c!].sort((x, y) => chordId(x).localeCompare(chordId(y))), k = chordId(a) + '|' + chordId(b), e = pairs.get(k) ?? { a, b, n: 0 }
    e.n++; pairs.set(k, e)
  })
  const byEase = [...core].sort((a, b) => difficulty(a.chord) - difficulty(b.chord) || b.beats - a.beats)
  const parts = new Map<string, number>(); s.analysis.sections.forEach((x, i) => { if (!parts.has(x.label)) parts.set(x.label, i) })
  return [
    { title: 'Get ready', steps: [{ id: 'tune', kind: 'tune', title: 'Tune your guitar', why: 'Nothing sounds right until this is right', href: `${base}/tune` }] },
    { title: 'Learn the shapes', steps: byEase.map(c => ({ id: 'c:' + chordId(c.chord), kind: 'chord', chord: c.chord, title: name(c.chord), why: `${['', 'Easy', 'Easy', 'Medium', 'Hard', 'Hard'][difficulty(c.chord)]}. Used for ${c.beats} beats`, href: `${base}/chord/${encodeURIComponent(chordId(c.chord))}` })) },
    { title: 'Switch between them', steps: [...pairs.values()].sort((a, b) => b.n - a.n).slice(0, 5).map(p => ({ id: `x:${chordId(p.a)}|${chordId(p.b)}`, kind: 'change', title: `${name(p.a)} to ${name(p.b)}`, why: `Happens ${p.n} time${p.n > 1 ? 's' : ''} in the song`, href: `${base}/change/${encodeURIComponent(chordId(p.a))}/${encodeURIComponent(chordId(p.b))}` })) },
    { title: 'Get the rhythm', steps: [{ id: 'strum', kind: 'strum', title: 'Pick in time', why: 'Down-picking and palm muting, slow to song speed', href: `${base}/strum` }] },
    { title: 'Learn it part by part', steps: [...parts].map(([l, i]) => ({ id: 'p:' + l, kind: 'part', title: `Part ${l}`, why: 'Loop it slowly until it feels easy', href: `${base}/play/${i}` })) },
    { title: 'Learn the riffs', steps: [...parts].map(([l, i]) => ({ id: 'r:' + l, kind: 'riff', title: `Part ${l} riff`, why: 'Note-by-note tab, made from the recording', href: `${base}/riff/${i}` })) },
    { title: 'Play the song', steps: [{ id: 'song', kind: 'song', title: 'Whole song, with the recording', why: 'Slow it down first if you need to', href: `${base}/play/all` }] },
  ].filter(x => x.steps.length) as Stage[]
}
