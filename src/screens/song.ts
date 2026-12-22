import { chordBox, esc } from '../draw'
import { chordStats, coreChords, plan, playing } from '../lesson'
import { DEEP } from '../dsp'
import { isPhone } from '../native'
import { type Mode, type Song, saveSong } from '../store'
import { type Chord, chordId, chordLong, noteName, shapes, usesFlats } from '../theory'
import { $, choices, clock, namer, note, onChoice, page } from '../ui'

type Tab = 'lessons' | 'chords' | 'parts'
/** The tab last used, so Back returns to where the player was. */
let last: { id: string; tab: Tab } = { id: '', tab: 'lessons' }

/** Most common bar length. */
function perBar(bars: number[]) { const n = new Map<number, number>(); bars.slice(1).forEach((b, i) => n.set(b - bars[i], (n.get(b - bars[i]) ?? 0) + 1)); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 4 }

export function song(s: Song) {
  if (last.id !== s.id) last = { id: s.id, tab: 'lessons' }
  const a = s.analysis, stages = plan(s, namer(s)), all = stages.flatMap(x => x.steps), next = all.find(x => !s.done.includes(x.id))
  page({
    title: s.title, sub: s.artist, back: '#/', right: `<a class="btn quiet" href="#/song/${s.id}/edit">Edit</a>`,
    body: `<div class="facts"><div><b>${noteName(a.key.root, usesFlats(a.key))} ${a.key.minor ? 'minor' : 'major'}</b><span>Key</span></div><div><b>${Math.round(a.bpm)} bpm</b><span>Speed</span></div><div><b>${perBar(a.bars)} beats</b><span>Per bar</span></div><div><b>${clock(a.duration)}</b><span>Length</span></div></div>
    ${choices('tabs', 'Song sections', [['lessons', 'Lessons'], ['chords', 'Chords'], ['parts', 'Parts']], last.tab)}<div id="tab"></div>`,
    foot: next ? `<a class="btn main grow" href="${next.href}">${s.done.length ? 'Continue' : 'Start'}: ${esc(next.title)}</a>` : `<a class="btn main grow" href="#/song/${s.id}/play/all">Play the whole song</a>`,
  })
  const draw = () => {
    $('#tab').innerHTML = { lessons, chords, parts }[last.tab](s)
    if (last.tab === 'chords') onChoice('mode', async m => { s.mode = m as Mode; await saveSong(s); song(s) })
  }
  onChoice('tabs', t => { last.tab = t as Tab; draw() }); draw()
}

function lessons(s: Song) {
  const a = s.analysis, stages = plan(s, namer(s)), all = stages.flatMap(x => x.steps), next = all.find(x => !s.done.includes(x.id))
  const heard = a.confidence.filter((_, i) => a.chords[i]), sure = heard.reduce((x, y) => x + y, 0) / Math.max(1, heard.length)
  return `${a.smart ? '' : note('Better listening is available.', 'Tap Edit, then Listen again, to redo this song with it.', 'warn')}
  ${isPhone && a.smart && a.deep !== DEEP ? `<a class="item card deep" href="#/song/${s.id}/deep"><div class="grow"><b>${a.bass ? 'Update the chords' : 'Deep listen'}</b><span>${a.bass ? 'Deep listen got better. This takes under a minute.' : 'Better chords and bass notes. Takes a few minutes, once.'}</span></div><span aria-hidden="true">›</span></a>` : ''}
  ${s.clip ? note('This is a 30-second preview.', 'Add the full file to learn the whole song.', 'warn') : ''}
  ${sure < 0.6 ? note('This one was hard to hear.', 'Expect some wrong chords. You can correct them with Fix chord while playing along.', 'warn') : ''}
  ${next ? '' : note('You finished every step.', 'Now play it for someone.', 'good')}
  <div style="margin-top:16px">${stages.map((g, k) => {
    const d = g.steps.filter(x => s.done.includes(x.id)).length
    return `<details ${next && g.steps.includes(next) ? 'open' : ''}><summary><i class="dot ${d === g.steps.length ? 'on' : ''}">${d === g.steps.length ? '✓' : k + 1}</i>${g.title}<span>${d} of ${g.steps.length}</span></summary>${g.steps.map(x => {
      const ok = s.done.includes(x.id)
      return `<a class="item ${x === next ? 'next' : ''}" href="${x.href}"><i class="dot ${ok ? 'on' : ''}" role="img" aria-label="${ok ? 'Done' : 'Not done'}">${ok ? '✓' : ''}</i><div class="grow"><b>${esc(x.title)}</b><span>${esc(x.why)}</span></div></a>`
    }).join('')}</details>`
  }).join('')}</div>`
}

function chords(s: Song) {
  const a = s.analysis, p = playing(s), nm = namer(s), core = coreChords(p.chords), rest = chordStats(p.chords).slice(core.length)
  const tile = (c: Chord, beats: number) => { const sh = shapes(c)[0]; return sh ? `<a href="#/song/${s.id}/chord/${encodeURIComponent(chordId(c))}"><b>${nm(c)}</b>${chordBox(sh, chordLong(c), false)}<span>${beats} beats</span></a>` : '' }
  const modes: [Mode, string][] = [['full', 'As recorded'], ['power', 'Power chords'], ['easy', 'Easy + capo']]
  return `<div class="field"><span>How do you want to play it?</span>${choices('mode', 'Version', modes, s.mode)}</div>
  ${s.mode === 'easy' ? (p.capo ? note(`Put a capo on fret ${p.capo}.`, 'These shapes are easier and still match the recording.') : note('No capo needed.', '7ths and sus chords are simplified.')) : ''}
  ${Math.abs(a.tuningCents) > 15 ? note(`The recording is ${Math.abs(a.tuningCents)} cents ${a.tuningCents > 0 ? 'sharp' : 'flat'}.`, 'Your guitar may sound slightly off against it.') : ''}
  <h2>Main chords</h2><div class="tiles">${core.map(c => tile(c.chord, c.beats)).join('')}</div>
  ${rest.length ? `<h2>Only now and then</h2><div class="tiles">${rest.map(c => tile(c.chord, c.beats)).join('')}</div>` : ''}`
}

function parts(s: Song) {
  const a = s.analysis, p = playing(s), nm = namer(s), at = (b: number) => Math.max(0, a.beats[b] ?? a.duration), base = `#/song/${s.id}`
  const letters = [...new Set(a.sections.map(x => x.label))]
  const row = (i: number) => { const x = a.sections[i]; return `<div class="item"><div class="grow"><b>${clock(at(x.start))} to ${clock(at(x.end))}</b><span>${coreChords(p.chords.slice(x.start, x.end)).slice(0, 4).map(c => nm(c.chord)).join(' ')}</span></div><a class="btn" href="${base}/play/${i}">Chords</a><a class="btn" href="${base}/riff/${i}">Riff</a></div>` }
  return `<div style="margin-top:8px"><div class="item"><div class="grow"><b>Whole song</b><span>0:00 to ${clock(a.duration)}</span></div><a class="btn" href="${base}/play/all">Chords</a></div>  </div>${letters.map((l, k) => { const at0 = a.sections.flatMap((x, i) => (x.label === l ? [i] : [])); return `<details ${k ? '' : 'open'}><summary><b>Part ${l}</b><span>${at0.length > 1 ? `plays ${at0.length} times` : 'plays once'}</span></summary>${at0.map(row).join('')}</details>` }).join('')}
  <p class="small">Parts with the same letter sound alike. Learn one and you know the others.</p>`
}
