import '@fontsource-variable/bricolage-grotesque'
import './style.css'
import { analyzeInWorker, decode, metronome, openMic, output, recordMic, strum, toWav } from './audio'
import { chordBox, esc, TAB_PX, tabSvg } from './draw'
import { checkStrum, detectPitch } from './dsp'
import { type Step, coreChords, plan, playing } from './lesson'
import { transcribe } from './riff'
import { type Hit, fetchAudio, searchSongs } from './search'
import { type Mode, type Song, allSongs, getSong, removeSong, saveSong } from './store'
import { guessTuning, toTab, TUNINGS } from './tab'
import { type Chord, type Quality, OPEN, QUALITIES, barre, chordId, chordLong, chordName, nameFromFile, noteName, placementSteps, same, shapes, transpose, usesFlats } from './theory'

const app = document.getElementById('app')!
const $ = <T extends HTMLElement = HTMLElement>(s: string) => app.querySelector<T>(s)!
const on = (sel: string, f: (el: HTMLElement) => void) => app.querySelectorAll<HTMLElement>(sel).forEach(e => e.addEventListener('click', () => f(e)))
let cleanup: (() => void)[] = [], visit = 0
const onLeave = (f: () => void) => cleanup.push(f)
const show = (html: string) => { app.innerHTML = html }
const go = (h: string) => { if (location.hash === h) void route(); else location.hash = h }
const header = (title: string, back: string, extra = '') => `<div class="top"><a class="btn quiet back" href="${back}" aria-label="Back"><svg width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></a><div class="t">${esc(title)}</div>${extra}</div>`
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const micError = (e: unknown) => `<b>The microphone did not start.</b> Allow it in Android Settings, Apps, Fretwise, Permissions. (${esc(String((e as Error).message ?? e))})`
const parseId = (id: string): Chord => { const [r, q] = id.split(':'); return { root: Number(r) % 12 || 0, q: (QUALITIES.includes(q as Quality) ? q : '') as Quality } }

async function markDone(s: Song, id: string) { if (!s.done.includes(id)) { s.done.push(id); await saveSong(s) } }

/* ---------- Library ---------- */
async function home() {
  const songs = await allSongs()
  show(`<div class="top"><div class="t" style="font-size:20px">Fretwise</div><a class="btn quiet" href="#/tuner">Tuner</a></div>
  ${songs.length ? '' : '<h1>Pick a song. Learn to play it.</h1><p style="margin:10px 0 20px">Give it a recording and it works out the chords and riffs, then teaches you step by step.</p>'}
  <a class="btn main wide" href="#/add">Add a song</a>
  ${songs.length ? '<h2>Your songs</h2>' : ''}
  ${songs.map(s => { const st = plan(s, c => chordName(c)).flatMap(x => x.steps), d = st.filter(x => s.done.includes(x.id)).length
    return `<a class="item" href="#/song/${s.id}"><div class="grow"><b>${esc(s.title)}</b><span>${esc(s.artist || 'Unknown artist')} · ${d} of ${st.length} steps done${s.clip ? ' · 30-second preview' : ''}</span><div class="bar" style="margin-top:6px"><i style="width:${100 * d / st.length}%"></i></div></div></a>` }).join('')}`)
}

function add() {
  show(`${header('Add a song', '#/')}
  <h1>Where is the song?</h1>
  <h2>A file on your phone</h2><p>Best results. The whole song, full quality.</p>
  <label class="btn main wide" style="margin-top:10px;color:#24100a;font-size:16px;margin-bottom:0" for="file">Choose audio file</label><input id="file" type="file" accept="audio/*" hidden>
  <h2>Listen to it playing</h2><p>Play it from Spotify, YouTube or a speaker near the phone. Good for songs you have no file of.</p>
  <button class="wide" id="rec" style="margin-top:10px">Start listening</button>
  <h2>Search by name</h2><p>Finds official 30-second previews. Good for a first look, not the full song.</p>
  <form id="f" class="row" style="margin-top:10px"><input id="q" class="grow" aria-label="Song and artist" placeholder="Song and artist" enterkeyhint="search"><button>Search</button></form><div id="hits"></div><div id="msg" role="status"></div>`)
  const msg = (h: string) => ($('#msg').innerHTML = `<div class="note err">${h}</div>`)
  $<HTMLInputElement>('#file').onchange = e => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) { const n = nameFromFile(f.name); void importSong(f, n.title, n.artist) } }
  let stop: Awaited<ReturnType<typeof recordMic>> | null = null, timer = 0, busy = false
  onLeave(() => { clearInterval(timer); if (stop) void stop(false) })
  $('#rec').onclick = async () => {
    if (busy) return
    if (stop) { const s = stop; stop = null; clearInterval(timer); const b = await s(true); if (b) void importSong(b, 'Recorded song', '', false, true); return }
    busy = true; const my = visit
    try { const s = await recordMic(); if (my !== visit) return void s(false); stop = s; const t0 = Date.now(), tick = () => ($('#rec').textContent = `Stop and analyse (${clock((Date.now() - t0) / 1000)})`); tick(); timer = window.setInterval(tick, 500) }
    catch (e) { if (my === visit) msg(micError(e)) } finally { busy = false }
  }
  $<HTMLFormElement>('#f').onsubmit = async e => {
    e.preventDefault(); const q = $<HTMLInputElement>('#q').value.trim(); if (!q) return
    const my = visit; $('#hits').innerHTML = '<p>Searching…</p>'; let hits: Hit[]
    try { hits = await searchSongs(q) } catch { if (my === visit) { $('#hits').innerHTML = ''; msg('<b>Search did not work.</b> Check your internet, or use a file instead.') } return }
    if (my !== visit) return
    $('#hits').innerHTML = hits.length ? hits.map((h, i) => `<button class="item wide" style="background:none;border-width:0 0 1px;border-radius:0;padding:10px 0;text-align:left;justify-content:flex-start" data-i="${i}">${h.art ? `<img src="${esc(h.art)}" width="48" height="48" alt="" style="border-radius:8px">` : ''}<div><b>${esc(h.title)}</b><span>${esc(h.artist)} · ${esc(h.album)}</span></div></button>`).join('') : '<p>Nothing found. Try the artist name too, or use a file.</p>'
    on('#hits [data-i]', async el => { const h = hits[+el.dataset.i!]; try { $('#hits').innerHTML = '<p>Getting the preview…</p>'; const b = await fetchAudio(h.preview); if (my === visit) void importSong(b, h.title, h.artist, true) } catch { if (my === visit) { $('#hits').innerHTML = ''; msg('<b>The preview did not download.</b> Try again, or use a file.') } } })
  }
}

async function importSong(b: Blob, title: string, artist: string, clip = false, recorded = false) {
  leave(); const my = visit
  show(`${header('Working it out', '#/add')}<h1>${esc(title)}</h1><p id="s" role="status" style="margin:16px 0 8px">Opening the audio</p><div class="bar"><i id="b"></i></div><p style="margin-top:16px">This stays on your phone. Nothing is uploaded.</p>`)
  try {
    const x = await decode(b)
    if (x.length < 22050 * 4) throw new Error('That clip is under 4 seconds. Use a longer one.')
    const audio = recorded ? toWav(x) : b
    const analysis = await analyzeInWorker(x, (p, s) => { if (my === visit) { $('#s').textContent = s; $('#b').style.width = `${p * 100}%` } })
    if (my !== visit) return
    if (!analysis.chords.some(Boolean)) throw new Error('No music heard. Turn the volume up and try again.')
    const s: Song = { id: crypto.randomUUID(), title, artist, analysis, audio, added: Date.now(), done: [], mode: 'full', clip }
    await saveSong(s); go(`#/song/${s.id}/edit`)
  } catch (e) { if (my === visit) show(`${header('Add a song', '#/add')}<div class="note err"><b>Could not read that song.</b> ${esc(String((e as Error).message ?? e))}</div><a class="btn wide" href="#/add">Try another way</a>`) }
}

/* ---------- Song ---------- */
function editSong(s: Song) {
  show(`${header('Song details', `#/song/${s.id}`)}<form id="f"><label for="t">Song name</label><input id="t" value="${esc(s.title)}" required><label for="a">Artist</label><input id="a" value="${esc(s.artist)}"><button class="main wide" style="margin-top:20px">Save</button></form><button class="quiet wide" id="del" style="margin-top:28px">Delete this song</button>`)
  $<HTMLFormElement>('#f').onsubmit = async e => { e.preventDefault(); s.title = $<HTMLInputElement>('#t').value.trim() || s.title; s.artist = $<HTMLInputElement>('#a').value.trim(); await saveSong(s); location.replace(`#/song/${s.id}`) }
  let sure = false
  $('#del').onclick = async () => { if (!sure) { sure = true; $('#del').textContent = 'Tap again to delete it and your progress'; return } await removeSong(s.id); location.replace('#/') }
}

function song(s: Song) {
  const a = s.analysis, p = playing(s), fl = usesFlats(p.key), nm = (c: Chord) => chordName(c, fl), stages = plan(s, nm), all = stages.flatMap(x => x.steps), next = all.find(x => !s.done.includes(x.id))
  const sounding = a.confidence.filter((_, i) => a.chords[i]), conf = sounding.reduce((x, y) => x + y, 0) / Math.max(1, sounding.length), concert = usesFlats(a.key)
  show(`${header('', '#/', `<a class="btn quiet" href="#/song/${s.id}/edit">Edit</a>`)}
  <h1>${esc(s.title)}</h1><p>${esc(s.artist)}</p>
  <div class="facts"><div><b>${noteName(a.key.root, concert)} ${a.key.minor ? 'minor' : 'major'}</b><span>Key (best guess)</span></div><div><b>${Math.round(a.bpm)}</b><span>Beats per minute</span></div><div><b>${coreChords(p.chords).length}</b><span>Main chords</span></div><div><b>${clock(a.duration)}</b><span>Length</span></div></div>
  <div class="seg" role="group" aria-label="Version">${([['full', 'As recorded'], ['power', 'Power chords'], ['easy', 'Easy + capo']] as [Mode, string][]).map(([m, l]) => `<button data-m="${m}" class="${s.mode === m ? 'on' : ''}" aria-pressed="${s.mode === m}">${l}</button>`).join('')}</div>
  ${s.mode === 'easy' ? `<div class="note">${p.capo ? `Put a <b>capo on fret ${p.capo}</b>. Shapes below are easier and still match the recording.` : '<b>No capo needed.</b> 7ths and sus chords are simplified.'}</div>` : ''}
  ${Math.abs(a.tuningCents) > 15 ? `<div class="note"><b>The recording is ${Math.abs(a.tuningCents)} cents ${a.tuningCents > 0 ? 'sharp' : 'flat'}.</b> Your guitar may sound slightly off against it.</div>` : ''}
  ${conf < 0.6 ? '<div class="note"><b>This one was hard to hear.</b> Expect some wrong chords. In play-along, pause and tap Fix chord to correct them.</div>' : ''}
  ${s.clip ? '<div class="note"><b>This is a 30-second preview.</b> Add the full file to learn the whole song.</div>' : ''}
  ${next ? `<a class="btn main wide" style="margin-top:14px" href="${next.href}">${s.done.length ? 'Continue' : 'Start'}: ${esc(next.title)}</a>` : '<div class="note"><b>You finished every step.</b> Now play it for someone.</div>'}
  <a class="btn wide" style="margin-top:10px" href="#/song/${s.id}/play/all">Play along now</a>
  ${stages.map(g => `<h2>${g.title}</h2>${g.steps.map(x => row(x, s, x === next)).join('')}`).join('')}`)
  on('[data-m]', async e => { s.mode = e.dataset.m as Mode; await saveSong(s); const y = scrollY; song(s); scrollTo(0, y) })
}
const row = (x: Step, s: Song, next: boolean) => { const d = s.done.includes(x.id); return `<a class="item ${next ? 'next' : ''}" href="${x.href}${x.kind === 'tune' ? '/' + s.id : ''}"><i class="dot ${d ? 'on' : ''}" aria-label="${d ? 'Done' : 'Not done'}" style="font-style:normal">${d ? '✓' : ''}</i><div class="grow"><b>${esc(x.title)}</b><span>${esc(x.why)}</span></div></a>` }

/** After a step, move straight on to the next unfinished one. */
async function finish(s: Song, id: string) {
  await markDone(s, id); const p = playing(s), n = plan(s, c => chordName(c, usesFlats(p.key))).flatMap(x => x.steps).find(x => !s.done.includes(x.id))
  location.replace(n ? n.href : `#/song/${s.id}`)
}

/* ---------- Learn one chord ---------- */
function chordPage(s: Song, id: string) {
  const c = parseId(id), p = playing(s), fl = usesFlats(p.key), all = shapes(c); let v = 0, stop: (() => void) | null = null
  const halt = () => { stop?.(); stop = null }; onLeave(halt)
  const draw = () => {
    const sh = all[v], b = barre(sh), muted = sh.f.some(f => f < 0)
    show(`${header('Learn the shape', `#/song/${s.id}`)}
    <h1 class="center">${chordName(c, fl)}</h1><p class="center" style="margin-bottom:10px">${chordLong(c, fl)}${p.capo ? `, capo ${p.capo}` : ''}</p>${chordBox(sh, chordLong(c, fl))}
    <div class="row" style="margin:14px 0"><button class="grow" id="hear">Hear it</button><button class="grow" id="slow">Slowly</button>${all.length > 1 ? `<button class="grow" id="alt">Shape ${v + 1}/${all.length}</button>` : ''}</div>
    <ol class="steps">${placementSteps(sh).map(t => { const f = ['Index', 'Middle', 'Ring', 'Pinky'].findIndex(n => t.startsWith(n)) + 1; return `<li><i class="f${f}"></i><div>${t}</div></li>` }).join('')}</ol>
    <div class="note"><b>Teacher's tip.</b> ${c!.q === '5' ? 'On electric, keep this shape locked and slide it up or down the neck. Let the underside of your index finger rest on the thinner strings so they stay silent under distortion.' : b ? 'Barre buzzing? Pull back with your arm instead of squeezing your thumb, and move closer to the fret.' : muted ? 'With gain on, muted strings matter as much as played ones. Touch them lightly with a spare fingertip or your thumb.' : 'Pick one string at a time. If one buzzes, move that finger closer to the fret before you press harder.'}</div>
    <h2>Check my chord</h2><p>Strum once and let it ring. Clean tone works best.</p><button class="wide" id="mic" style="margin-top:10px">Listen to me</button><div id="fb" role="status"></div>
    <button class="main wide" id="done" style="margin-top:20px">I can play this</button>`)
    $('#hear').onclick = () => strum(sh, p.capo); $('#slow').onclick = () => strum(sh, p.capo, 0.55)
    if (all.length > 1) $('#alt').onclick = () => { halt(); v = (v + 1) % all.length; draw() }
    $('#done').onclick = () => finish(s, 'c:' + chordId(c))
    let starting = false
    $('#mic').onclick = async () => {
      if (starting) return
      if (stop) { halt(); $('#mic').textContent = 'Listen to me'; return }
      starting = true; let good = 0; const my = visit
      try {
        const st = await openMic(x => {
          const r = checkStrum(x, transpose(c, p.capo), sh.f.map((f, i) => (f < 0 ? null : OPEN[i] + f + p.capo))); if (!r) return
          const ok = r.rootOk && r.fit > 0.82; good = ok ? good + 1 : 0
          const fb = $('#fb'); if (!fb) return
          if (good >= 3) fb.innerHTML = r.quiet.length && r.quiet.length < 3 ? `<div class="note"><b>That's ${chordName(c, fl)}.</b> String ${r.quiet.map(i => 6 - i).reverse().join(' and ')} may be quiet. Check that finger.</div>` : `<div class="note" style="border-color:var(--ok)"><b>That's it. Clean ${chordName(c, fl)}.</b> Take your hand off and do it again.</div>`
          else if (!ok) fb.innerHTML = `<div class="note">${r.rootOk ? 'Close. Check each finger against the picture.' : r.sure ? `Not there yet. It sounds more like ${noteName(r.heard - p.capo, fl)}. Check you start on the right string.` : 'Not there yet. Strum again and let every string ring.'}</div>`
        })
        if (my !== visit) st(); else { stop = st; $('#mic').textContent = 'Stop listening' }
      } catch (e) { if (my === visit) $('#fb').innerHTML = `<div class="note err">${micError(e)}</div>` } finally { starting = false }
    }
  }
  if (all.length) draw(); else go(`#/song/${s.id}`)
}

/* ---------- One-minute changes ---------- */
function changePage(s: Song, ia: string, ib: string) {
  const a = parseId(ia), b = parseId(ib), fl = usesFlats(playing(s).key), sa = shapes(a)[0], sb = shapes(b)[0]; let n = 0, left = 60, timer = 0
  onLeave(() => clearInterval(timer))
  const keep = [1, 2, 3, 4].filter(g => { const i = sa.g.indexOf(g); return i >= 0 && sb.g[i] === g && sa.f[i] === sb.f[i] })
  const slide = same({ root: 0, q: a!.q }, { root: 0, q: b!.q }) && a!.q === '5' && sa.g.indexOf(1) === sb.g.indexOf(1)
  show(`${header('Switch chords', `#/song/${s.id}`)}<div class="row"><div class="grow center"><h1>${chordName(a, fl)}</h1>${chordBox(sa, chordLong(a, fl), false)}</div><div class="grow center"><h1>${chordName(b, fl)}</h1>${chordBox(sb, chordLong(b, fl), false)}</div></div>
  <div class="note"><b>Teacher's tip.</b> ${slide ? 'Same shape, same strings. Loosen, slide, press. Never let your fingers leave the strings.' : keep.length ? `Keep your ${keep.map(g => ['', 'index', 'middle', 'ring', 'pinky'][g]).join(' and ')} finger down. It does not move between these two.` : 'Move all fingers together as one shape. Look at the next chord before you leave this one.'}</div>
  <p>One minute. Tap the big button each time you land a clean change. Aim for 30.</p>
  <button class="wide" id="tap" style="height:150px;margin:14px 0;flex-direction:column"><span class="huge" id="n">0</span><span id="l">Tap to start</span></button><button class="main wide" id="done">Next step</button>`)
  $('#tap').onclick = () => {
    if (!timer) { n = 0; left = 60; $('#n').textContent = '0'; $('#l').textContent = '60 seconds left'
      timer = window.setInterval(() => { left--; $('#l').textContent = left ? `${left} seconds left` : n >= 30 ? 'Song-ready. Tap to go again' : 'Good work. Tap to beat it'; if (!left) { clearInterval(timer); timer = 0; const t = $<HTMLButtonElement>('#tap'); t.disabled = true; setTimeout(() => (t.disabled = false), 1200) } }, 1000)
    } else $('#n').textContent = String(++n)
  }
  $('#done').onclick = () => finish(s, `x:${ia}|${ib}`)
}

/* ---------- Picking ---------- */
const PATTERNS: [string, string, string][] = [
  ['Whole beats', 'D . D . D . D .', 'One down-pick per beat. Tap your foot with it.'],
  ['Driving eighths', 'D D D D D D D D', 'All down-picks, two per beat. The core of rock and metal rhythm. Stay loose at the wrist.'],
  ['Palm-muted chug', 'D m m m D m m m', 'Rest the side of your picking hand on the strings right at the bridge for every beat marked mute. Lift it on 1 and 3 so those ring.'],
  ['Alternate picking', 'D U D U D U D U', 'Down, up, down, up. Small movements. This is how you reach fast riffs.'],
]
function strumPage(s: Song) {
  let i = 0, stop: (() => void) | null = null; const full = Math.round(s.analysis.bpm); let bpm = Math.max(40, Math.round(full * 0.6)); onLeave(() => stop?.())
  const draw = () => {
    const [name, pat, tip] = PATTERNS[i]
    show(`${header('Pick in time', `#/song/${s.id}`)}<h1>${name}</h1><div class="beats">${pat.split(' ').map((x, k) => `<div data-k="${k}">${{ D: '↓', U: '↑', m: '↓', '.': '·' }[x]}<small>${x === 'm' ? 'mute' : k % 2 ? '&' : k / 2 + 1}</small></div>`).join('')}</div><p>${tip}</p>
    <div class="row" style="margin:20px 0"><button id="dn" aria-label="Slower">−</button><div class="grow center"><span class="huge" id="bpm">${bpm}</span><p>The song is ${full}</p></div><button id="up" aria-label="Faster">+</button></div>
    <button class="main wide" id="go">${stop ? 'Stop' : 'Start the click'}</button><div class="row" style="margin-top:10px"><button class="grow" id="nx">Next pattern</button><button class="grow" id="done">Done</button></div>`)
    const start = () => { stop?.(); stop = metronome(bpm, 2, n => app.querySelectorAll('[data-k]').forEach((e, k) => e.classList.toggle('on', k === n % 8))) }
    const set = (d: number) => { bpm = Math.max(40, Math.min(240, bpm + d)); $('#bpm').textContent = String(bpm); if (stop) start() }
    $('#dn').onclick = () => set(-5); $('#up').onclick = () => set(5)
    $('#go').onclick = () => { if (stop) { stop(); stop = null } else start(); $('#go').textContent = stop ? 'Stop' : 'Start the click' }
    $('#nx').onclick = () => { stop?.(); stop = null; i = (i + 1) % PATTERNS.length; draw() }
    $('#done').onclick = () => finish(s, 'strum')
  }
  draw()
}

/* ---------- Playback shared by play-along and riffs ---------- */
function player(s: Song, from: number, to: number, frame: (t: number) => void) {
  const url = URL.createObjectURL(s.audio), a = new Audio(url); a.preservesPitch = true; let raf = 0, range: [number, number] = [from, to]
  a.addEventListener('loadedmetadata', () => { a.currentTime = range[0] }, { once: true })
  const tick = () => { if (!a.paused && a.currentTime >= range[1] - 0.03) a.currentTime = range[0]; frame(a.currentTime); raf = requestAnimationFrame(tick) }
  raf = requestAnimationFrame(tick)
  a.onended = () => { a.currentTime = range[0]; void a.play() }
  let lock: { release(): Promise<void> } | null = null
  const nav = navigator as Navigator & { wakeLock?: { request(k: 'screen'): Promise<{ release(): Promise<void> }> } }
  nav.wakeLock?.request('screen').then(l => { lock = l }).catch(() => {})
  onLeave(() => { cancelAnimationFrame(raf); a.pause(); a.src = ''; URL.revokeObjectURL(url); void lock?.release() })
  return { a, setRange(f: number, t: number) { range = [f, t]; a.currentTime = f } }
}
const SPEEDS = [0.5, 0.6, 0.75, 0.9, 1]
const speedChips = (r: number) => `<div class="chips" role="group" aria-label="Speed">${SPEEDS.map(x => `<button data-r="${x}" class="${x === r ? 'on' : ''}">${x * 100}%</button>`).join('')}</div>`
function wireSpeed(a: HTMLAudioElement) { on('[data-r]', e => { a.playbackRate = +e.dataset.r!; app.querySelectorAll('[data-r]').forEach(x => x.classList.toggle('on', x === e)) }) }
function wirePlay(a: HTMLAudioElement) {
  const b = $('#pl'); b.onclick = () => { if (a.paused) void a.play().catch(() => { b.textContent = 'This file will not play' }); else a.pause() }
  a.onplay = () => (b.textContent = 'Pause'); a.onpause = () => (b.textContent = 'Play')
}

function playPage(s: Song, part: string) {
  const an = s.analysis, p = playing(s), fl = usesFlats(p.key), secs = an.sections, beats = an.beats
  let sel = part === 'all' ? -1 : Math.min(secs.length - 1, Math.max(0, Number(part) || 0)), cur = -1
  const bounds = (): [number, number] => sel < 0 ? [0, an.duration] : [Math.max(0, beats[secs[sel].start]), beats[secs[sel].end] ?? an.duration]
  const slow = sel >= 0 ? 0.6 : 1, short = (c: Chord) => chordName(c, fl)
  const grid = () => secs.map((x, k) => {
    if (sel >= 0 && k !== sel) return ''
    let o = `<div class="lab">Part ${x.label}</div>`, i = x.start
    while (i < x.end) {
      const phase = ((i - an.barOffset) % 4 + 4) % 4, end = Math.min(x.end, i + 4 - phase)
      o += `<div class="m">${'<span></span>'.repeat(phase)}${Array.from({ length: end - i }, (_, j) => { const b = i + j, c = p.chords[b], first = j === 0 || !same(c, p.chords[b - 1]); return `<button data-b="${b}" class="${an.confidence[b] < 0.4 ? 'low' : ''}" aria-label="Beat ${b + 1}, ${short(c)}">${first && c ? short(c) : ''}</button>` }).join('')}</div>`; i = end
    }
    return o
  }).join('')
  show(`${header(s.title, `#/song/${s.id}`)}<div class="now"><div><h3 id="c1"></h3><div id="d1"></div></div><div class="n"><p id="nl">Next</p><h3 id="c2"></h3><div id="d2"></div></div></div><div class="count" id="cnt" aria-hidden="true"></div>
  <div class="row"><button class="main grow" id="pl">Play</button><button id="fix">Fix chord</button></div>${speedChips(slow)}
  <div class="chips" role="group" aria-label="Part to loop"><button data-s="-1" class="${sel < 0 ? 'on' : ''}">Whole song</button>${secs.map((x, i) => `<button data-s="${i}" class="${i === sel ? 'on' : ''}">${x.label} ${clock(Math.max(0, beats[x.start]))}</button>`).join('')}</div>
  <div class="grid" id="g">${grid()}</div><p style="font-size:14px;margin-top:8px">Tap a beat to jump there. Yellow means the app was unsure.</p><div id="ed"></div><button class="wide" id="done" style="margin-top:14px">${sel < 0 ? 'I can play the song' : `I can play part ${secs[sel].label}`}</button>`)
  const update = (t: number) => {
    let i = beats.findIndex(b => b > t + 0.02); i = (i < 0 ? beats.length : i) - 1; if (i < 0) i = 0
    if (i === cur) return
    const was = cur; cur = i; $(`[data-b="${was}"]`)?.classList.remove('on')
    const el = $(`[data-b="${i}"]`); if (el) { el.classList.add('on'); const g = $('#g'), m = el.parentElement!; if (!pl.a.paused && (m.offsetTop < g.scrollTop || m.offsetTop > g.scrollTop + g.clientHeight - 110)) g.scrollTop = m.offsetTop - 30 }
    const c = p.chords[i]; let j = i + 1; while (j < beats.length && same(p.chords[j], c)) j++; let a0 = i; while (a0 > 0 && same(p.chords[a0 - 1], c)) a0--
    const n = p.chords[j] ?? null, key = chordId(c) + a0 + ':' + chordId(n), box = $('#c1')
    if (box.dataset.k !== key) { box.dataset.k = key; box.textContent = c ? short(c) : 'Rest'; $('#d1').innerHTML = c ? chordBox(shapes(c)[0], chordLong(c, fl), false) : ''; $('#c2').textContent = n ? short(n) : ''; $('#nl').textContent = n ? 'Next' : ''; $('#d2').innerHTML = n ? chordBox(shapes(n)[0], chordLong(n, fl), false) : '' }
    const left = Math.min(8, j - i), tot = Math.min(8, j - a0); $('#cnt').innerHTML = Array.from({ length: tot }, (_, k) => `<i class="${k < left ? 'on' : ''}"></i>`).join('')
  }
  const pl = player(s, ...bounds(), update); pl.a.defaultPlaybackRate = slow; pl.a.playbackRate = slow
  wirePlay(pl.a); wireSpeed(pl.a)
  const wireBeats = () => on('[data-b]', e => { pl.a.currentTime = Math.max(0, beats[+e.dataset.b!] + 0.03) }); wireBeats()
  on('[data-s]', e => { sel = +e.dataset.s!; app.querySelectorAll('[data-s]').forEach(x => x.classList.toggle('on', x === e)); $('#g').innerHTML = grid(); $('#g').scrollTop = 0; wireBeats(); pl.setRange(...bounds()); cur = -1; $('#ed').innerHTML = ''; $('#done').textContent = sel < 0 ? 'I can play the song' : `I can play part ${secs[sel].label}` })
  $('#done').onclick = () => finish(s, sel < 0 ? 'song' : 'p:' + secs[sel].label)
  $('#fix').onclick = () => {
    pl.a.pause(); const at = Math.max(0, cur), was = an.chords[at], cf = usesFlats(an.key)
    $('#ed').innerHTML = `<div class="note"><b>Fix this chord</b><p>Use the real sounding chord${p.capo ? ', not the capo shape' : ''}. Heard: ${chordName(was, cf)}</p><div class="row"><div class="grow"><label for="er">Note</label><select id="er">${Array.from({ length: 12 }, (_, i) => `<option value="${i}" ${was?.root === i ? 'selected' : ''}>${noteName(i, cf)}</option>`).join('')}</select></div><div class="grow"><label for="eq">Type</label><select id="eq">${QUALITIES.map(q => `<option value="${q}" ${was?.q === q ? 'selected' : ''}>${chordLong({ root: 0, q }).slice(2)}</option>`).join('')}</select></div></div>
    <button id="et" class="wide" style="margin-top:12px">Hear it</button><div class="row" style="margin-top:10px"><button id="e1" class="grow">Fix here</button><button id="e2" class="grow">Fix every ${chordName(was, cf)}</button></div></div>`
    $('#ed').scrollIntoView({ block: 'center' })
    const val = (): Chord => ({ root: +$<HTMLSelectElement>('#er').value, q: $<HTMLSelectElement>('#eq').value as Quality })
    const apply = async (all: boolean) => {
      const c = val()
      if (all) an.chords.forEach((x, i) => { if (same(x, was)) { an.chords[i] = c; an.confidence[i] = 1 } })
      else { let i = at, j = at; while (i > 0 && same(an.chords[i - 1], was)) i--; while (j < an.chords.length - 1 && same(an.chords[j + 1], was)) j++; for (; i <= j; i++) { an.chords[i] = c; an.confidence[i] = 1 } }
      await saveSong(s); leave(); playPage(s, sel < 0 ? 'all' : String(sel))
    }
    $('#et').onclick = () => strum(shapes(val())[0]); $('#e1').onclick = () => apply(false); $('#e2').onclick = () => apply(true)
  }
}

/* ---------- Riff tab ---------- */
function riffPage(s: Song, part: string) {
  const an = s.analysis, i = Math.min(an.sections.length - 1, Math.max(0, Number(part) || 0)), x = an.sections[i], from = Math.max(0, an.beats[x.start]), to = Math.min(an.beats[x.end] ?? an.duration, from + 30)
  show(`${header(`Part ${x.label} riff`, `#/song/${s.id}`)}<h1>Part ${x.label}, note by note</h1><p style="margin:8px 0 16px">Your phone listens to ${Math.round(to - from)} seconds and writes a tab. It hears every instrument, so a full band gives extra notes. Trust the repeated pattern, not each single number.</p><button class="main wide" id="go">Make the tab</button><div id="out"></div>`)
  const my = visit
  $('#go').onclick = async () => {
    $<HTMLButtonElement>('#go').disabled = true; $('#out').innerHTML = '<p id="st" role="status" style="margin:14px 0 8px">Loading the listener</p><div class="bar"><i id="b"></i></div>'
    try {
      const notes = await transcribe(await decode(s.audio), from, to, p => { if (my === visit) { $('#st').textContent = 'Writing down the notes'; $('#b').style.width = `${p * 100}%` } })
      if (my !== visit) return
      if (!notes.length) throw new Error('No clear notes in this part.')
      let tuning = 'Standard', lead = false; $('#go').remove(); const hint = guessTuning(notes)
      $('#out').innerHTML = `<div class="row"><div class="grow"><label for="tu">Tuning</label><select id="tu">${Object.keys(TUNINGS).map(k => `<option ${k === tuning ? 'selected' : ''}>${k}</option>`).join('')}</select></div></div>${hint !== 'Standard' ? `<p style="font-size:14px;margin-top:8px">The lowest note here fits ${hint}. If that is the guitar and not the bass, switch to it.</p>` : ''}<div class="seg" style="margin:12px 0"><button id="allN" class="on">All notes</button><button id="topN">Main line only</button></div><div class="tab" id="tab"></div><button class="main wide" id="pl" style="margin-top:12px">Play</button>${speedChips(0.5)}
      <div class="note"><b>How to practise it.</b> Take two beats at a time. Play them slowly 5 times with no mistakes, add the next two, then join them. Bottom line is your thickest string. The number is the fret.</div><button class="wide" id="done">I can play this riff</button>`
      const draw = () => {
        let l = notes; if (lead) l = notes.filter(n => !notes.some(m => m !== n && Math.abs(m.t - n.t) < 0.05 && (m.amp > n.amp || (m.amp === n.amp && m.midi > n.midi))))
        $('#tab').innerHTML = tabSvg(toTab(l, TUNINGS[tuning]), TUNINGS[tuning], from, to, an.beats)
      }
      draw(); $<HTMLSelectElement>('#tu').onchange = e => { tuning = (e.target as HTMLSelectElement).value; draw() }
      const pick = (v: boolean) => { lead = v; $('#allN').classList.toggle('on', !v); $('#topN').classList.toggle('on', v); draw() }
      $('#allN').onclick = () => pick(false); $('#topN').onclick = () => pick(true)
      const pl = player(s, from, to, t => { const c = app.querySelector('#cur'); if (!c) return; const px = 44 + (t - from) * TAB_PX; c.setAttribute('x1', String(px)); c.setAttribute('x2', String(px)); if (!pl.a.paused) $('#tab').scrollLeft = px - 110 })
      pl.a.defaultPlaybackRate = 0.5; pl.a.playbackRate = 0.5; wirePlay(pl.a); wireSpeed(pl.a)
      $('#done').onclick = () => finish(s, 'r:' + x.label)
    } catch (e) { if (my === visit) { $('#out').innerHTML = `<div class="note err"><b>No tab this time.</b> ${esc(String((e as Error).message ?? e))}</div>`; const g = $<HTMLButtonElement>('#go'); if (g) g.disabled = false } }
  }
}

/* ---------- Tuner ---------- */
function tunerPage(id?: string) {
  let tn = 'Standard', stop: (() => void) | null = null, starting = false; const my = visit; onLeave(() => stop?.())
  show(`${header('Tuner', id ? `#/song/${id}` : '#/')}<label for="tu">Tuning</label><select id="tu">${Object.keys(TUNINGS).map(k => `<option>${k}</option>`).join('')}</select><div class="center" style="margin-top:28px"><div class="huge" id="n">–</div><p id="h" role="status">Pick one string at a time</p></div><div class="meter"><i id="m"></i></div><div class="row" id="st"></div><button class="main wide" id="go" style="margin-top:20px">Start tuner</button>${id ? '<button class="wide" id="done" style="margin-top:10px">My guitar is in tune</button>' : ''}`)
  const strings = () => ($('#st').innerHTML = TUNINGS[tn].map((m, i) => `<div class="grow center" data-i="${i}"><b>${noteName(m)}</b><p style="font-size:13px">${6 - i}</p></div>`).join('')); strings()
  $<HTMLSelectElement>('#tu').onchange = e => { tn = (e.target as HTMLSelectElement).value; strings() }
  $('#go').onclick = async () => {
    if (starting) return
    if (stop) { stop(); stop = null; $('#go').textContent = 'Start tuner'; return }
    starting = true
    try {
      const st = await openMic(x => {
        const p = detectPitch(x.subarray(x.length - 4096)); if (p === null) return
        const t = TUNINGS[tn], i = t.reduce((b, m, k) => (Math.abs(m - p) < Math.abs(t[b] - p) ? k : b), 0), cents = Math.round((p - t[i]) * 100)
        $('#n').textContent = noteName(t[i]); $('#h').textContent = Math.abs(cents) <= 5 ? 'In tune' : cents < 0 ? `Tighten (${-cents} cents low)` : `Loosen (${cents} cents high)`
        $('#m').style.left = `${50 + Math.max(-48, Math.min(48, cents))}%`; $('#m').style.background = Math.abs(cents) <= 5 ? 'var(--ok)' : 'var(--ink)'
        app.querySelectorAll<HTMLElement>('[data-i]').forEach((e, k) => (e.style.color = k === i ? 'var(--hot)' : ''))
      })
      if (my !== visit) st(); else { stop = st; $('#go').textContent = 'Stop' }
    } catch (e) { if (my === visit) $('#h').innerHTML = micError(e) } finally { starting = false }
  }
  if (id) $('#done').onclick = async () => { const s = await getSong(id); if (s) await finish(s, 'tune') }
}

/* ---------- Routing ---------- */
function leave() { visit++; cleanup.forEach(f => f()); cleanup = [] }
async function route() {
  leave(); const my = visit, [, page, id, view, a, b] = location.hash.split('/').map(decodeURIComponent)
  scrollTo(0, 0)
  if (page === 'add') return add()
  if (page === 'tuner') return tunerPage(id)
  if (page === 'song' && id) {
    const s = await getSong(id); if (my !== visit) return
    if (!s) return go('#/')
    if (view === 'edit') return editSong(s)
    if (view === 'chord') return chordPage(s, a)
    if (view === 'change') return changePage(s, a, b)
    if (view === 'strum') return strumPage(s)
    if (view === 'play') return playPage(s, a)
    if (view === 'riff') return riffPage(s, a)
    return song(s)
  }
  return home()
}
window.addEventListener('hashchange', () => void route())
document.addEventListener('pointerdown', () => output(), { once: true })
void navigator.storage?.persist?.()
void route()
