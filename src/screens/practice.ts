import { metronome, openMic, strum } from '../audio'
import { chordBox } from '../draw'
import { checkStrum, detectPitch } from '../dsp'
import { playing } from '../lesson'
import type { Song } from '../store'
import { TUNINGS } from '../tab'
import { type Chord, type Quality, OPEN, QUALITIES, barre, chordId, chordLong, chordName, noteName, placementSteps, same, shapes, transpose, usesFlats } from '../theory'
import { $, app, choices, field, finish, go, lessonFoot, micError, note, onChoice, onLeave, page, stepLabel, visit } from '../ui'

const parseId = (id: string): Chord => { const [r, q] = id.split(':'); return { root: Number(r) % 12 || 0, q: (QUALITIES.includes(q as Quality) ? q : '') as Quality } }
const TIP = "Teacher's tip."

/** Start/stop button for anything that listens through the microphone. */
function micButton(start: string, stopText: string, frame: (x: Float32Array<ArrayBuffer>) => void, fail: (e: unknown) => void) {
  let stop: (() => void) | null = null, starting = false; const halt = () => { stop?.(); stop = null }; onLeave(halt)
  $('#go').onclick = async () => {
    if (starting) return
    if (stop) { halt(); $('#go').textContent = start; return }
    starting = true; const my = visit
    try { const st = await openMic(frame); if (my !== visit) st(); else { stop = st; $('#go').textContent = stopText } }
    catch (e) { if (my === visit) fail(e) } finally { starting = false }
  }
}

export function chordPage(s: Song, id: string) {
  const c = parseId(id), p = playing(s), fl = usesFlats(p.key), name = chordName(c, fl), all = shapes(c); if (!all.length) return go(`#/song/${s.id}`)
  let sh = all[0], good = 0
  page({ title: `Learn ${name}`, sub: stepLabel(s, 'c:' + chordId(c)), back: `#/song/${s.id}`, foot: lessonFoot('Check my chord'), body: `
    <p class="center">${chordLong(c, fl)}${p.capo ? `, capo ${p.capo}` : ''}</p><div id="box"></div><div id="fb" role="status"></div>
    <div class="row" style="margin-top:16px"><button class="grow" id="hear">Hear it</button><button class="grow" id="slow">String by string</button></div>
    ${all.length > 1 ? field('Where on the neck', choices('shape', 'Shape', all.map((_, i) => [String(i), `Shape ${i + 1}`]), '0', all.length > 4)) : ''}
    <h2>Place your fingers</h2><div id="how"></div>` })
  const draw = () => {
    good = 0; $('#fb').innerHTML = ''; $('#box').innerHTML = chordBox(sh, chordLong(c, fl))
    $('#how').innerHTML = `<ol class="steps">${placementSteps(sh).map(t => `<li><i class="f${['Index', 'Middle', 'Ring', 'Pinky'].findIndex(n => t.startsWith(n)) + 1}"></i><div>${t}</div></li>`).join('')}</ol>
    ${note(TIP, c!.q === '5' ? 'On electric, keep this shape locked and slide it up or down the neck. Let the underside of your index finger rest on the thinner strings so they stay silent under distortion.' : barre(sh) ? 'Barre buzzing? Pull back with your arm instead of squeezing your thumb, and move closer to the fret.' : sh.f.some(f => f < 0) ? 'With gain on, muted strings matter as much as played ones. Touch them lightly with a spare fingertip or your thumb.' : 'Pick one string at a time. If one buzzes, move that finger closer to the fret before you press harder.')}`
  }
  draw(); onChoice('shape', v => { sh = all[+v]; draw() })
  $('#hear').onclick = () => strum(sh, p.capo); $('#slow').onclick = () => strum(sh, p.capo, 0.55); $('#done').onclick = () => finish(s, 'c:' + chordId(c))
  micButton('Check my chord', 'Stop listening', x => {
    const fb = $('#fb'); if (!fb) return
    if (!fb.innerHTML) fb.innerHTML = note('Listening.', 'Strum once and let it ring. A clean tone works best.')
    const r = checkStrum(x, transpose(c, p.capo), sh.f.map((f, i) => (f < 0 ? null : OPEN[i] + f + p.capo))); if (!r) return
    const ok = r.rootOk && r.fit > 0.82; good = ok ? good + 1 : 0
    if (good >= 3) fb.innerHTML = r.quiet.length && r.quiet.length < 3 ? note(`That's ${name}.`, `String ${r.quiet.map(i => 6 - i).reverse().join(' and ')} may be quiet. Check that finger.`, 'good') : note(`That's it. Clean ${name}.`, 'Take your hand off and do it again.', 'good')
    else if (!ok) fb.innerHTML = r.rootOk ? note('Close.', 'Check each finger against the picture.') : note('Not there yet.', r.sure ? `It sounds more like ${noteName(r.heard - p.capo, fl)}. Check you start on the right string.` : 'Strum again and let every string ring.')
  }, e => { $('#fb').innerHTML = micError(e) })
}

export function changePage(s: Song, ia: string, ib: string) {
  const a = parseId(ia), b = parseId(ib), fl = usesFlats(playing(s).key), sa = shapes(a)[0], sb = shapes(b)[0], id = `x:${ia}|${ib}`; if (!sa || !sb) return go(`#/song/${s.id}`)
  let n = 0, left = 0, timer = 0; onLeave(() => clearInterval(timer))
  const keep = [1, 2, 3, 4].filter(g => { const i = sa.g.indexOf(g); return i >= 0 && sb.g[i] === g && sa.f[i] === sb.f[i] })
  const slide = same({ root: 0, q: a!.q }, { root: 0, q: b!.q }) && a!.q === '5' && sa.g.indexOf(1) === sb.g.indexOf(1)
  page({ title: `${chordName(a, fl)} to ${chordName(b, fl)}`, sub: stepLabel(s, id), back: `#/song/${s.id}`, foot: lessonFoot('Start one minute'), body: `
  <div class="row">${[[a, sa], [b, sb]].map(([c, sh]) => `<div class="grow center"><h2 style="margin:0">${chordName(c as Chord, fl)}</h2>${chordBox(sh as typeof sa, chordLong(c as Chord, fl), false)}</div>`).join('')}</div>
  ${note(TIP, slide ? 'Same shape, same strings. Loosen, slide, press. Never let your fingers leave the strings.' : keep.length ? `Keep your ${keep.map(g => ['', 'index', 'middle', 'ring', 'pinky'][g]).join(' and ')} finger down. It does not move between these two.` : 'Move all fingers together as one shape. Look at the next chord before you leave this one.')}
  <button class="pad" id="tap" disabled><span class="huge" id="n">0</span><span id="l" role="status">Tap here on each clean change. Aim for 30.</span></button>` })
  const tap = $<HTMLButtonElement>('#tap'), end = (text: string) => { clearInterval(timer); timer = 0; tap.disabled = true; $('#l').textContent = text; $('#go').textContent = 'Start one minute' }
  $('#go').onclick = () => {
    if (timer) return end('Stopped. Start again when you are ready.')
    n = 0; left = 60; tap.disabled = false; $('#n').textContent = '0'; $('#l').textContent = '60 seconds left'; $('#go').textContent = 'Stop'; tap.scrollIntoView({ block: 'center' })
    timer = window.setInterval(() => { left--; if (left) $('#l').textContent = `${left} seconds left`; else end(n >= 30 ? 'Song-ready.' : 'Good work. Beat it next time.') }, 1000)
  }
  tap.onclick = () => ($('#n').textContent = String(++n)); $('#done').onclick = () => finish(s, id)
}

const PATTERNS: [string, string, string][] = [
  ['Whole beats', 'D . D . D . D .', 'One down-pick per beat. Tap your foot with it.'],
  ['Eighths', 'D D D D D D D D', 'All down-picks, two per beat. The core of rock and metal rhythm. Stay loose at the wrist.'],
  ['Palm mute', 'D m m m D m m m', 'Rest the side of your picking hand on the strings right at the bridge for every beat marked mute. Lift it on 1 and 3 so those ring.'],
  ['Alternate', 'D U D U D U D U', 'Down, up, down, up. Small movements. This is how you reach fast riffs.'],
]
export function strumPage(s: Song) {
  let i = 0, stop: (() => void) | null = null; const full = Math.round(s.analysis.bpm); let bpm = Math.max(40, Math.round(full * 0.6)); onLeave(() => stop?.())
  page({ title: 'Pick in time', sub: stepLabel(s, 'strum'), back: `#/song/${s.id}`, foot: lessonFoot('Start the click'), body: `
  ${field('Pattern', choices('pat', 'Pattern', PATTERNS.map((x, k) => [String(k), x[0]]), '0'))}<div id="p"></div>
  <h2>Speed</h2><div class="row"><button id="dn" aria-label="Slower">−</button><div class="grow center"><span class="huge" id="bpm">${bpm}</span><p>The song is ${full}. Add 5 when it feels easy.</p></div><button id="up" aria-label="Faster">+</button></div>` })
  const draw = () => { const [, pat, tip] = PATTERNS[i]; $('#p').innerHTML = `<div class="beats">${pat.split(' ').map((x, k) => `<div data-k="${k}">${{ D: '↓', U: '↑', m: '↓', '.': '·' }[x]}<small>${x === 'm' ? 'mute' : k % 2 ? '&' : k / 2 + 1}</small></div>`).join('')}</div>${note(TIP, tip)}` }
  const start = () => { stop?.(); stop = metronome(bpm, 2, n => app.querySelectorAll('[data-k]').forEach((e, k) => e.classList.toggle('on', k === n % 8))) }
  const set = (d: number) => { bpm = Math.max(40, Math.min(240, bpm + d)); $('#bpm').textContent = String(bpm); if (stop) start() }
  draw(); onChoice('pat', v => { i = +v; draw() }); $('#dn').onclick = () => set(-5); $('#up').onclick = () => set(5)
  $('#go').onclick = () => { if (stop) { stop(); stop = null } else start(); $('#go').textContent = stop ? 'Stop' : 'Start the click' }
  $('#done').onclick = () => finish(s, 'strum')
}

export function tunerPage(s?: Song) {
  let tn = 'Standard'; const START = 'Start tuner'
  page({ title: 'Tuner', sub: s ? stepLabel(s, 'tune') : undefined, back: s ? `#/song/${s.id}` : undefined, nav: s ? undefined : 'tuner', foot: s ? lessonFoot(START) : undefined, body: `
  ${field('Tuning', `<select id="tu" aria-label="Tuning">${Object.keys(TUNINGS).map(k => `<option>${k}</option>`).join('')}</select>`)}<div class="center" style="margin-top:24px"><div class="huge" id="n">–</div><p id="h" role="status">Pick one string at a time</p></div><div class="meter"><i id="m"></i></div><div class="row" id="st"></div>${s ? '' : `<button class="main wide" id="go" style="margin-top:24px">${START}</button>`}<div id="fb"></div>` })
  const strings = () => ($('#st').innerHTML = TUNINGS[tn].map((m, i) => `<div class="grow center" data-i="${i}"><b>${noteName(m)}</b><p class="small">${6 - i}</p></div>`).join('')); strings()
  $<HTMLSelectElement>('#tu').onchange = e => { tn = (e.target as HTMLSelectElement).value; strings() }
  micButton(START, 'Stop', x => {
    if (!$('#n')) return
    const p = detectPitch(x.subarray(x.length - 4096)); if (p === null) return
    const t = TUNINGS[tn], i = t.reduce((b, m, k) => (Math.abs(m - p) < Math.abs(t[b] - p) ? k : b), 0), cents = Math.round((p - t[i]) * 100), ok = Math.abs(cents) <= 5
    $('#n').textContent = noteName(t[i]); $('#h').textContent = ok ? 'In tune' : cents < 0 ? `Tighten (${-cents} cents low)` : `Loosen (${cents} cents high)`
    $('#m').style.left = `${50 + Math.max(-48, Math.min(48, cents))}%`; $('#m').style.background = ok ? 'var(--ok)' : 'var(--ink)'
    app.querySelectorAll<HTMLElement>('[data-i]').forEach((e, k) => (e.style.color = k === i ? 'var(--hot)' : ''))
  }, e => { $('#fb').innerHTML = micError(e) })
  if (s) $('#done').onclick = () => finish(s, 'tune')
}
