import type { Analysis } from './dsp'
/** full: as recorded. easy: plain triads plus a capo. power: rock-style power chords. */
export type Mode = 'full' | 'easy' | 'power'
export type Song = { id: string; title: string; artist: string; analysis: Analysis; audio: Blob; added: number; done: string[]; mode: Mode; clip?: boolean }
let db: Promise<IDBDatabase> | null = null
const open = () => (db ??= new Promise((ok, no) => {
  const r = indexedDB.open('fretwise', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' })
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error)
}))
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) {
  const d = await open()
  return new Promise<T>((ok, no) => {
    const t = d.transaction('songs', mode), r = f(t.objectStore('songs'))
    t.oncomplete = () => ok(r.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error)
  })
}
export const allSongs = () => run<Song[]>('readonly', s => s.getAll()).then(l => l.sort((a, b) => b.added - a.added))
export const getSong = (id: string) => run<Song | undefined>('readonly', s => s.get(id))
export const saveSong = (x: Song) => run('readwrite', s => s.put(x))
export const removeSong = (id: string) => run('readwrite', s => s.delete(id))
