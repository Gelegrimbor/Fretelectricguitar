import type { Analysis } from './dsp'
import type { Note } from './tab'
/** full: as recorded. easy: plain triads plus a capo. power: rock-style power chords. */
export type Mode = 'full' | 'easy' | 'power'
export type Song = { id: string; title: string; artist: string; analysis: Analysis; audio: Blob; added: number; done: string[]; mode: Mode; clip?: boolean }
let db: Promise<IDBDatabase> | null = null
const open = () => (db ??= new Promise((ok, no) => {
  const r = indexedDB.open('fretwise', 2)
  r.onupgradeneeded = () => { for (const n of ['songs', 'riffs']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }) }
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error)
}))
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>, store = 'songs') {
  const d = await open()
  return new Promise<T>((ok, no) => {
    const t = d.transaction(store, mode), r = f(t.objectStore(store))
    t.oncomplete = () => ok(r.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error)
  })
}
export const allSongs = () => run<Song[]>('readonly', s => s.getAll()).then(l => l.sort((a, b) => b.added - a.added))
export async function getSong(id: string) {
  const s = await run<Song | undefined>('readonly', x => x.get(id))
  // Songs saved by version 0.2 and earlier only stored where the first bar starts.
  const old = s?.analysis as (Analysis & { barOffset?: number }) | undefined
  if (old && !old.bars) { old.bars = []; for (let b = old.barOffset ?? 0; b < old.beats.length; b += 4) old.bars.push(b) }
  return s
}
export const saveSong = (x: Song) => run('readwrite', s => s.put(x))
export async function removeSong(id: string) { await dropRiffs(id); await run('readwrite', s => s.delete(id)) }

export type Instrument = 'guitar' | 'other' | 'bass' | 'mix'
/** One worked-out part. Times inside `notes` count from the start of the part. */
export type Riff = { id: string; notes: Partial<Record<Instrument, Note[]>>; audio: Partial<Record<'guitar' | 'other' | 'bass' | 'without', Blob>>; level: Partial<Record<Instrument, number>> }
/** The whole song split into instruments by Deep listen, 22 kHz mono. Kept so riffs need no second separation. */
export type Stems = { id: string; bass: Blob; other: Blob; guitar: Blob }
export const getStems = (song: string) => run<Stems | undefined>('readonly', s => s.get(`${song}/stems`), 'riffs')
export const saveStems = (s: Stems) => run('readwrite', x => x.put(s), 'riffs')
export const getRiff = (id: string) => run<Riff | undefined>('readonly', s => s.get(id), 'riffs')
export const saveRiff = (r: Riff) => run('readwrite', s => s.put(r), 'riffs')
export const dropRiffs = (song: string) => run('readwrite', s => s.delete(IDBKeyRange.bound(`${song}/`, `${song}/\uffff`)), 'riffs')
