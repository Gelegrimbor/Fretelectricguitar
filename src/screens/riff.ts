import { decode, decodePart, toWav } from '../audio'
import { TAB_PX, tabSvg } from '../draw'
import { RATE } from '../dsp'
import { isPhone, separate, stopSeparating } from '../native'
import { player, speedField, wirePlayer } from '../player'
import { halfRate } from '../resample'
import { transcribe } from '../riff'
import { type Instrument, type Riff, type Song, getRiff, getStems, saveRiff } from '../store'
import { type Note, guessTuning, toTab, TUNINGS } from '../tab'
import { $, app, busy, choices, clock, field, finish, lessonFoot, message, note, onChoice, onLeave, page, setBusy, stepLabel, visit } from '../ui'

const MAX = 30, QUIET = 0.004
const NAMES: Record<Instrument, string> = { guitar: 'Guitar', other: 'Synth, other', bass: 'Bass', mix: 'Whole band' }
const rms = (x: Float32Array) => Math.sqrt(x.reduce((t, v) => t + v * v, 0) / Math.max(1, x.length))
async function mono(b: Blob, from: number, to: number) { return (await decode(b)).slice(Math.floor(from * RATE), Math.floor(to * RATE)) }

export async function riffPage(s: Song, part: string, win: string) {
  const an = s.analysis, i = Math.min(an.sections.length - 1, Math.max(0, Number(part) || 0)), x = an.sections[i], my = visit
  const start = Math.max(0, an.beats[x.start]), stop = an.beats[x.end] ?? an.duration, count = Math.max(1, Math.round((stop - start) / MAX)), w = Math.min(count - 1, Math.max(0, Number(win) || 0)), len = Math.min(MAX * 1.5, (stop - start) / count)
  const from = start + w * len, to = from + len, id = `${s.id}/${i}-${w}`, saved = await getRiff(id); if (my !== visit) return
  const head = count > 1 ? field('Which stretch', choices('win', 'Stretch', Array.from({ length: count }, (_, k) => [String(k), clock(start + k * len)]), String(w), true)) : ''
  page({ title: `Part ${x.label} riff`, sub: stepLabel(s, 'r:' + x.label), back: `#/song/${s.id}`, foot: lessonFoot('Find the riff'), body: `${head}<div id="out"><p>${isPhone ? 'The app pulls the guitar out of the band, then writes what it plays as tab. This can take a few minutes the first time. After that it is saved.' : 'The app listens to this part and writes it as tab. It hears the whole band, so expect some extra notes.'}</p>${note('Trust the pattern.', 'It will get some notes wrong. Go by what repeats, and by your ear.')}</div>` })
  onChoice('win', v => location.replace(`#/song/${s.id}/riff/${i}/${v}`))
  $('#done').onclick = () => finish(s, 'r:' + x.label)
  onLeave(stopSeparating)
  const wait = (t: string) => { pl?.a.pause(); $('#out').innerHTML = busy(t); $<HTMLButtonElement>('#go').disabled = true }
  const fail = (e: unknown) => { if (my !== visit) return; $('#out').innerHTML = note('No tab this time.', message(e), 'warn'); const g = $<HTMLButtonElement>('#go'); g.disabled = false; g.textContent = 'Try again'; g.onclick = begin }

  async function begin() {
    let warn = ''; const r: Riff = { id, notes: {}, audio: {}, level: {} }
    try {
      wait('Opening the audio')
      const whole = await getStems(s.id); if (my !== visit) return
      if (whole) {
        const mix = await mono(s.audio, from, to), g = await mono(whole.guitar, from, to)
        for (const k of ['guitar', 'other', 'bass'] as const) { const y = k === 'guitar' ? g : await mono(whole[k], from, to); r.level[k] = rms(y); r.audio[k] = toWav(y) }
        if (my !== visit) return
        r.audio.without = toWav(mix.map((v, k) => v - (g[k] ?? 0)))
      } else if (isPhone) try {
        const { left, right } = await decodePart(s.audio, from, to); if (my !== visit) return
        setBusy(0, 'Pulling the guitar out of the band')
        const st = await separate(left, right, p => { if (my === visit) setBusy(p, 'Pulling the guitar out of the band') }); if (my !== visit) return
        const without = left.map((v, k) => (v + right[k]) / 2 - st.guitar[k])
        for (const k of ['guitar', 'other', 'bass'] as const) { r.level[k] = rms(st[k]); r.audio[k] = toWav(halfRate(st[k])) }
        r.audio.without = toWav(halfRate(without))
      } catch (e) { if (my !== visit) return; warn = `${message(e)} This tab was made from the whole band instead.` }
      const loud = r.level.guitar === undefined ? 'mix' : r.level.guitar >= QUIET ? 'guitar' : r.level.other! >= r.level.bass! ? 'other' : 'bass'
      await write(r, loud, warn)
    } catch (e) { fail(e) }
  }
  /** Writes down one instrument, or uses the saved result. */
  async function write(r: Riff, who: Instrument, warn = '') {
    if (!r.notes[who]) {
      wait('Writing down the notes')
      const audio = who === 'mix' ? await mono(s.audio, from, to) : await decode(r.audio[who]!); if (my !== visit) return
      const heard = await transcribe(audio, p => { if (my === visit) setBusy(p) }); if (my !== visit) return
      // Bass is written an octave up so it can be played on guitar.
      r.notes[who] = who === 'bass' ? heard.map(n => ({ ...n, midi: n.midi + 12 })) : heard
      if (!warn) await saveRiff(r); if (my !== visit) return
    }
    result(r, who, warn)
  }
  let pl: ReturnType<typeof player> | null = null
  function result(r: Riff, who: Instrument, warn: string) {
    const notes = r.notes[who]!, split = r.level.guitar !== undefined, hint = guessTuning(notes), list = split ? (['guitar', 'other', 'bass', 'mix'] as Instrument[]) : []
    let tuning = 'Standard', lead = false; pl?.a.pause()
    $('#out').innerHTML = `${warn ? note('Could not separate the guitar.', warn, 'warn') : ''}
      ${list.length ? field('Instrument', choices('who', 'Instrument', list.map(k => [k, NAMES[k]]), who)) : ''}
      ${split && r.level.guitar! < QUIET ? note('Hardly any guitar in this part.', 'The line comes from another instrument, written so you can play it on guitar.') : ''}
      ${notes.length ? '<div class="tab" id="tab"></div><p class="small" style="margin-top:4px">Bottom line is your thickest string. The number is the fret.</p>' : note('No clear notes here.', 'Try another instrument or another part.')}
      ${split ? field('Hear', choices('hear', 'Hear', [['all', 'Full song'], ['only', who === 'mix' ? 'Only guitar' : `Only ${who === 'other' ? 'synth' : who}`], ['without', 'No guitar']], 'all')) : ''}${speedField(0.5)}
      ${field('Notes', choices('lead', 'Notes', [['all', 'All notes'], ['top', 'Main line only']], 'all'))}
      ${field('Tuning', `<select id="tu" aria-label="Tuning">${Object.keys(TUNINGS).map(k => `<option>${k}</option>`).join('')}</select>`)}
      ${hint !== 'Standard' && who !== 'bass' ? `<p class="small">The lowest note here fits ${hint}. If the riff feels too low to reach, switch to it.</p>` : ''}
      ${note("Teacher's tip.", 'Take two beats at a time. Play them slowly 5 times with no mistakes, add the next two, then join them. Pick No guitar to play the part yourself.'.replace(split ? '' : ' Pick No guitar to play the part yourself.', ''))}`
    const g = $<HTMLButtonElement>('#go'); g.disabled = false; g.textContent = 'Play'
    const draw = () => {
      if (!notes.length) return
      const l: Note[] = lead ? notes.filter(n => !notes.some(m => m !== n && Math.abs(m.t - n.t) < 0.05 && (m.amp > n.amp || (m.amp === n.amp && m.midi > n.midi)))) : notes
      $('#tab').innerHTML = tabSvg(toTab(l, TUNINGS[tuning]), TUNINGS[tuning], 0, len, an.beats.map((b, k) => ({ t: b - from, bar: an.bars.includes(k) })))
    }
    draw(); $<HTMLSelectElement>('#tu').onchange = e => { tuning = (e.target as HTMLSelectElement).value; draw() }
    onChoice('lead', v => { lead = v === 'top'; draw() })
    const p = pl ??= player(s.audio, from, to, t => { const c = app.querySelector('#cur'); if (!c) return; const px = String(44 + (t - from) * TAB_PX); c.setAttribute('x1', px); c.setAttribute('x2', px); if (!p.a.paused) $('#tab').scrollLeft = +px - 110 })
    p.swap(s.audio, 0); wirePlayer(p, 0.5)
    onChoice('hear', v => { const b = v === 'only' ? r.audio[who === 'mix' ? 'guitar' : who] : v === 'without' ? r.audio.without : null; if (b) p.swap(b, from); else p.swap(s.audio, 0) })
    onChoice('who', v => void write(r, v as Instrument).catch(fail))
  }
  if (saved) { const who = (Object.keys(saved.notes) as Instrument[])[0]; if (who) result(saved, who, ''); else $('#go').onclick = begin } else $('#go').onclick = begin
}
