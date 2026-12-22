import { Capacitor, CapacitorHttp } from '@capacitor/core'
export type Hit = { title: string; artist: string; album: string; art: string; preview: string }
const https = (u: unknown) => (typeof u === 'string' && u.startsWith('https://') ? u : '')
/** Apple's public song search. It returns official 30-second previews, no account needed. */
export async function searchSongs(term: string): Promise<Hit[]> {
  const url = `https://itunes.apple.com/search?media=music&entity=song&limit=15&country=MY&term=${encodeURIComponent(term)}`
  let d: any
  if (Capacitor.isNativePlatform()) { d = (await CapacitorHttp.get({ url })).data; if (typeof d === 'string') d = JSON.parse(d) }
  else { const r = await fetch(url); if (!r.ok) throw new Error(`Search failed (${r.status})`); d = await r.json() }
  return (d.results ?? []).map((r: any) => ({ title: String(r.trackName ?? ''), artist: String(r.artistName ?? ''), album: String(r.collectionName ?? ''), art: https(r.artworkUrl100), preview: https(r.previewUrl) })).filter((h: Hit) => h.preview)
}
export async function fetchAudio(url: string): Promise<Blob> {
  if (Capacitor.isNativePlatform()) {
    const r = await CapacitorHttp.get({ url, responseType: 'arraybuffer' })
    if (r.status >= 400) throw new Error(`Download failed (${r.status})`)
    return new Blob([Uint8Array.from(atob(r.data), c => c.charCodeAt(0))], { type: 'audio/mp4' })
  }
  const r = await fetch(url); if (!r.ok) throw new Error(`Download failed (${r.status})`)
  return r.blob()
}
