import { analyzeInWorker, decode, recordMic, toWav } from '../audio'
import { esc } from '../draw'
import { isPhone } from '../native'
import { type Hit, fetchAudio, searchSongs } from '../search'
import { type Song, allSongs, dropRiffs, removeSong, saveSong } from '../store'
import { nameFromFile } from '../theory'
import { $, busy, clock, field, go, leave, message, micError, note, on, onLeave, page, setBusy, stepsOf, visit } from '../ui'

export async function home() {
  const my = visit, songs = await allSongs(); if (my !== visit) return
  page({ title: songs.length ? 'Your songs' : 'Fretwise', nav: 'songs', body: songs.length ? songs.map(s => {
    const st = stepsOf(s), d = st.filter(x => s.done.includes(x.id)).length
    return `<a class="item" href="#/song/${s.id}"><div class="grow"><b>${esc(s.title)}</b><span>${esc(s.artist || 'Unknown artist')} · ${d} of ${st.length} steps done${s.clip ? ' · preview' : ''}</span><div class="bar" style="margin-top:6px"><i style="width:${100 * d / st.length}%"></i></div></div></a>`
  }).join('') : `<p class="lead">Pick a song. Learn to play it.</p><p>Give it a recording. It works out the chords and riffs, then teaches you step by step.</p>
    <ol class="steps"><li><i class="f1"></i><div>Add a song from your phone, by listening, or by name.</div></li><li><i class="f2"></i><div>Learn the shapes, changes and rhythm in short lessons.</div></li><li><i class="f3"></i><div>Play each part along with the real recording.</div></li></ol>
    <a class="btn main wide" href="#/add">Add your first song</a>` })
}

export function add() {
  page({ title: 'Add a song', nav: 'add', body: `<div id="msg" role="status"></div>
  <section class="card"><h2>From your phone</h2><p>Best results. The whole song, full quality.</p><button class="main wide" id="pick">Choose audio file</button><input id="file" type="file" accept="audio/*" hidden></section>
  <section class="card"><h2>By listening</h2><p>Play it from Spotify, YouTube or a speaker near the phone.</p><button class="wide" id="rec">Start listening</button></section>
  <section class="card"><h2>By name</h2><p>Finds official 30-second previews. A first look, not the full song.</p>
  <form id="f" class="row"><input id="q" class="grow" aria-label="Song and artist" placeholder="Song and artist" enterkeyhint="search"><button>Search</button></form><div id="hits"></div></section>` })
  const problem = (title: string, text: string) => { $('#msg').innerHTML = note(title, text, 'warn'); scrollTo(0, 0) }
  $('#pick').onclick = () => $<HTMLInputElement>('#file').click()
  $<HTMLInputElement>('#file').onchange = e => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) { const n = nameFromFile(f.name); void importSong(f, { title: n.title, artist: n.artist }) } }
  let stop: Awaited<ReturnType<typeof recordMic>> | null = null, timer = 0, starting = false
  onLeave(() => { clearInterval(timer); if (stop) void stop(false) })
  $('#rec').onclick = async () => {
    if (starting) return
    if (stop) { const s = stop; stop = null; clearInterval(timer); const b = await s(true); if (b) void importSong(b, { title: 'Recorded song', artist: '', recorded: true }); return }
    starting = true; const my = visit
    try { const s = await recordMic(); if (my !== visit) return void s(false); stop = s; const t0 = Date.now(), tick = () => ($('#rec').textContent = `Stop and work it out (${clock((Date.now() - t0) / 1000)})`); tick(); timer = window.setInterval(tick, 500) }
    catch (e) { if (my === visit) { $('#msg').innerHTML = micError(e); scrollTo(0, 0) } } finally { starting = false }
  }
  $<HTMLFormElement>('#f').onsubmit = async e => {
    e.preventDefault(); const q = $<HTMLInputElement>('#q').value.trim(); if (!q) return
    const my = visit; $('#hits').innerHTML = '<p class="gap">Searching</p>'; let hits: Hit[]
    try { hits = await searchSongs(q) } catch { if (my === visit) { $('#hits').innerHTML = ''; problem('Search did not work.', 'Check your internet, or use a file instead.') } return }
    if (my !== visit) return
    $('#hits').innerHTML = hits.length ? hits.map((h, i) => `<button class="item" data-i="${i}">${h.art ? `<img src="${esc(h.art)}" width="48" height="48" alt="">` : ''}<div class="grow"><b>${esc(h.title)}</b><span>${esc(h.artist)} · ${esc(h.album)}</span></div></button>`).join('') : '<p class="gap">Nothing found. Try the artist name too, or use a file.</p>'
    on('#hits [data-i]', async el => {
      const h = hits[+el.dataset.i!]; $('#hits').innerHTML = '<p class="gap">Getting the preview</p>'
      try { const b = await fetchAudio(h.preview); if (my === visit) void importSong(b, { title: h.title, artist: h.artist, clip: true }) }
      catch { if (my === visit) { $('#hits').innerHTML = ''; problem('The preview did not download.', 'Try again, or use a file.') } }
    })
  }
}

/** Works a song out. Pass `old` to listen again to a saved song with the current listener. */
async function importSong(b: Blob, o: { title: string; artist: string; clip?: boolean; recorded?: boolean; old?: Song }) {
  leave(); const my = visit, back = o.old ? `#/song/${o.old.id}/edit` : '#/add'
  page({ title: 'Working it out', sub: o.title, back, body: `${busy('Opening the audio')}<p class="gap">This stays on your phone. Nothing is uploaded.</p>` })
  try {
    const x = await decode(b)
    if (x.length < 22050 * 4) throw new Error('That clip is under 4 seconds. Use a longer one.')
    const audio = o.recorded ? toWav(x) : b
    const analysis = await analyzeInWorker(x, (p, s) => { if (my === visit) setBusy(p, s) })
    if (my !== visit) return
    if (!analysis.chords.some(Boolean)) throw new Error('No music heard. Turn the volume up and try again.')
    if (o.old) {
      // Parts may have moved, so only progress that does not depend on them is kept.
      const s = o.old; s.analysis = analysis; s.done = s.done.filter(d => !/^[pr]:|^song$/.test(d)); await dropRiffs(s.id); await saveSong(s); return go(`#/song/${s.id}`)
    }
    const s: Song = { id: crypto.randomUUID(), title: o.title, artist: o.artist, analysis, audio, added: Date.now(), done: [], mode: 'full', clip: o.clip }
    await saveSong(s); go(`#/song/${s.id}/edit`)
  } catch (e) { if (my === visit) page({ title: 'Working it out', sub: o.title, back, body: note('Could not read that song.', message(e), 'warn'), foot: `<a class="btn main grow" href="${back}">Go back</a>` }) }
}
export const listenAgain = (s: Song) => importSong(s.audio, { title: s.title, artist: s.artist, old: s })

export function editSong(s: Song) {
  page({ title: 'Song details', sub: s.title, back: `#/song/${s.id}`, body: `<form id="f">${field('Song name', `<input id="t" aria-label="Song name" value="${esc(s.title)}" required>`)}${field('Artist', `<input id="a" aria-label="Artist" value="${esc(s.artist)}">`)}</form>
  <h2>More</h2>${isPhone ? `<a class="btn wide" href="#/song/${s.id}/deep">Deep listen</a><p class="small" style="margin:4px 0 16px">Splits the band apart for better chords, bass notes and quicker riffs. Takes a few minutes.</p>` : ''}<button class="wide" id="again">Listen again</button><p class="small" style="margin:4px 0 16px">Works the song out from scratch. Chord fixes and part progress are replaced.</p><button class="wide" id="del">Delete this song</button>`, foot: '<button class="main grow" form="f">Save</button>' })
  $<HTMLFormElement>('#f').onsubmit = async e => { e.preventDefault(); s.title = $<HTMLInputElement>('#t').value.trim() || s.title; s.artist = $<HTMLInputElement>('#a').value.trim(); await saveSong(s); location.replace(`#/song/${s.id}`) }
  const twice = (id: string, ask: string, f: () => void) => { let sure = false; $(id).onclick = () => { if (sure) return f(); sure = true; $(id).textContent = ask } }
  twice('#again', 'Tap again to start over', () => void listenAgain(s))
  twice('#del', 'Tap again to delete it and your progress', async () => { await removeSong(s.id); location.replace('#/') })
}
