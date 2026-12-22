import { strum } from '../audio'
import { chordBox } from '../draw'
import { playing, slash } from '../lesson'
import { player, speedField, wirePlayer } from '../player'
import { type Song, saveSong } from '../store'
import { type Chord, type Quality, QUALITIES, bassName, bassSpot, chordId, chordLong, chordName, mod, noteName, same, shapes, usesFlats } from '../theory'
import { $, choices, clock, field, finish, leave, lessonFoot, on, onChoice, page, stepLabel } from '../ui'

export function playPage(s: Song, part: string) {
  const an = s.analysis, p = playing(s), fl = usesFlats(p.key), secs = an.sections, beats = an.beats, short = (c: Chord) => chordName(c, fl)
  let sel = part === 'all' ? -1 : Math.min(secs.length - 1, Math.max(0, Number(part) || 0)), cur = -1
  const bounds = (): [number, number] => sel < 0 ? [0, an.duration] : [Math.max(0, beats[secs[sel].start]), beats[secs[sel].end] ?? an.duration]
  const title = () => (sel < 0 ? 'Whole song' : `Part ${secs[sel].label}`), step = () => (sel < 0 ? 'song' : 'p:' + secs[sel].label), slow = sel >= 0 ? 0.6 : 1, starts = new Set(an.bars)
  /** Chord name with its bass note, such as G/B, at the pitch the player fingers it. */
  const low = (i: number) => { const b = slash(s, i); return b === null ? null : mod(b - p.capo) }, full = (i: number) => { const c = p.chords[i], b = low(i); return c ? short(c) + (b === null ? '' : '/' + bassName(c, b, fl)) : 'Rest' }
  const cell = (b: number, first: boolean) => { const c = p.chords[b]; return `<button data-b="${b}" class="${an.confidence[b] < 0.4 ? 'low' : ''}" aria-label="Beat ${b + 1}, ${full(b)}">${c && (first || full(b) !== full(b - 1)) ? full(b) : ''}</button>` }
  const grid = () => secs.map((x, k) => {
    if (sel >= 0 && k !== sel) return ''
    let o = `<div class="lab">Part ${x.label}</div>`
    for (let i = x.start; i < x.end;) { let e = i + 1; while (e < x.end && !starts.has(e)) e++; o += `<div class="m">${Array.from({ length: e - i }, (_, j) => cell(i + j, !j)).join('')}</div>`; i = e }
    return o
  }).join('')
  /** Bass notes bar by bar, with where to play them. */
  const walk = () => {
    if (!an.bass) return ''
    const rows = an.bars.flatMap((b, k) => {
      const e = Math.min(an.bars[k + 1] ?? beats.length, beats.length); if (sel >= 0 && (b < secs[sel].start || b >= secs[sel].end)) return []
      const out: string[] = []; let last: number | null = null
      for (let i = b; i < e; i++) { const n = an.bass![i]; if (n !== null && n !== last) { const pc = mod(n - p.capo), at = bassSpot(pc); out.push(`${bassName(p.chords[i], pc, fl)} <span>${at.string} string, ${at.fret ? `fret ${at.fret}` : 'open'}</span>`); last = n } }
      return out.length ? [`<div><span>${clock(Math.max(0, beats[b]))}</span><div style="display:block">${out.join(' &nbsp; ')}</div></div>`] : []
    })
    return rows.length ? `<details><summary>Bass line<span>every bass note</span></summary><div class="walk">${rows.join('')}</div></details>` : ''
  }
  page({ title: title(), sub: stepLabel(s, step()), back: `#/song/${s.id}`, right: '<button class="quiet" id="fix">Fix chord</button>', foot: lessonFoot('Play'), body: `
  <div class="now"><div><h2 id="c1"></h2><div id="d1"></div></div><div class="n"><p id="nl">Next</p><h2 id="c2"></h2><div id="d2"></div></div></div><div class="count" id="cnt" aria-hidden="true"></div>
  <div id="ed"></div><div class="grid" id="g">${grid()}</div><p class="small" style="margin-top:8px">Each box is one bar. Tap a beat to jump there. Yellow means the app was unsure.</p>
  <div id="walk">${walk()}</div>${speedField(slow)}${field('Loop', choices('loop', 'Part to loop', [['-1', 'Whole song'], ...secs.map((x, i): [string, string] => [String(i), `${x.label} ${clock(Math.max(0, beats[x.start]))}`])], String(sel), true))}` })
  $('#loop [aria-pressed=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  const update = (t: number) => {
    let i = beats.findIndex(b => b > t + 0.02); i = Math.max(0, (i < 0 ? beats.length : i) - 1); if (i === cur) return
    $(`[data-b="${cur}"]`)?.classList.remove('on'); cur = i
    const el = $(`[data-b="${i}"]`); if (el) { el.classList.add('on'); const g = $('#g'), m = el.parentElement!; if (!pl.a.paused && (m.offsetTop < g.scrollTop || m.offsetTop > g.scrollTop + g.clientHeight - 110)) g.scrollTop = m.offsetTop - 30 }
    const c = p.chords[i], me = full(i); let j = i + 1; while (j < beats.length && full(j) === me) j++; let a0 = i; while (a0 > 0 && full(a0 - 1) === me) a0--
    const n = p.chords[j] ?? null, key = me + a0 + ':' + chordId(n), box = $('#c1'), draw = (x: Chord, k: number) => { const sh = x && shapes(x)[0], b = k < beats.length ? low(k) : null, at = b === null ? null : bassSpot(b); return (sh ? chordBox(sh, chordLong(x, fl), false) : '') + (at ? `<p class="small center">Bass ${bassName(x, b!, fl)}: ${at.string} string, ${at.fret ? `fret ${at.fret}` : 'open'}</p>` : '') }
    if (box.dataset.k !== key) { box.dataset.k = key; box.textContent = me; $('#d1').innerHTML = draw(c, i); $('#c2').textContent = n ? full(j) : ''; $('#nl').textContent = n ? 'Next' : ''; $('#d2').innerHTML = draw(n, j) }
    const left = Math.min(8, j - i), tot = Math.min(8, j - a0); $('#cnt').innerHTML = Array.from({ length: tot }, (_, k) => `<i class="${k < left ? 'on' : ''}"></i>`).join('')
  }
  const pl = player(s.audio, ...bounds(), update); wirePlayer(pl, slow)
  const wireBeats = () => on('[data-b]', e => pl.seek(beats[+e.dataset.b!] + 0.03)); wireBeats()
  onChoice('loop', v => { sel = +v; $('#g').innerHTML = grid(); $('#g').scrollTop = 0; $('#walk').innerHTML = walk(); wireBeats(); pl.setRange(...bounds()); cur = -1; $('#ed').innerHTML = ''; $('header h1').textContent = title(); $('header p').textContent = stepLabel(s, step()) })
  $('#done').onclick = () => finish(s, step())
  $('#fix').onclick = () => {
    if ($('#ed').innerHTML) { $('#ed').innerHTML = ''; return }
    pl.a.pause(); const at = Math.max(0, cur), was = an.chords[at], cf = usesFlats(an.key)
    $('#ed').innerHTML = `<div class="card"><h2>Fix this chord</h2><p>Heard: ${chordName(was, cf)}.${p.capo ? ' Use the real sounding chord, not the capo shape.' : ''}</p><div class="row"><div class="grow field" style="margin:0"><label for="er">Note</label><select id="er">${Array.from({ length: 12 }, (_, i) => `<option value="${i}" ${was?.root === i ? 'selected' : ''}>${noteName(i, cf)}</option>`).join('')}</select></div><div class="grow field" style="margin:0"><label for="eq">Type</label><select id="eq">${QUALITIES.map(q => `<option value="${q}" ${was?.q === q ? 'selected' : ''}>${chordLong({ root: 0, q }).slice(2)}</option>`).join('')}</select></div></div>
    <button id="et" class="wide" style="margin-top:12px">Hear it</button><div class="row" style="margin-top:8px"><button id="e1" class="grow">Fix here</button><button id="e2" class="grow">Fix every ${chordName(was, cf)}</button></div></div>`
    $('#ed').scrollIntoView({ block: 'center' })
    const val = (): Chord => ({ root: +$<HTMLSelectElement>('#er').value, q: $<HTMLSelectElement>('#eq').value as Quality })
    const apply = async (all: boolean) => {
      const c = val(), mark = (i: number) => { an.chords[i] = c; an.confidence[i] = 1; if (!(an.fixed ??= []).includes(i)) an.fixed.push(i) }
      if (all) an.chords.forEach((x, i) => { if (same(x, was)) mark(i) })
      else { let i = at, j = at; while (i > 0 && same(an.chords[i - 1], was)) i--; while (j < an.chords.length - 1 && same(an.chords[j + 1], was)) j++; for (; i <= j; i++) mark(i) }
      await saveSong(s); leave(); playPage(s, sel < 0 ? 'all' : String(sel))
    }
    $('#et').onclick = () => { const sh = shapes(val())[0]; if (sh) strum(sh) }; $('#e1').onclick = () => apply(false); $('#e2').onclick = () => apply(true)
  }
}
