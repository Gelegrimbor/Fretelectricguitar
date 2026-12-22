import { analyzeInWorker, cut, decode, decodeStereo, toWav } from '../audio'
import { isPhone, separate, stopSeparating } from '../native'
import { halfRate } from '../resample'
import type { Parts } from '../dsp'
import { type Song, dropRiffs, getStems, saveSong, saveStems } from '../store'
import { $, busy, clock, go, message, note, onLeave, page, setBusy, visit } from '../ui'

/** Seconds handed to the separator at once, and how much extra it hears on each side so joins are clean. */
const WINDOW = 23, EDGE = 1, RATE = 22050
const about = (sec: number) => (sec < 50 ? 'Less than a minute left' : `About ${Math.ceil(sec / 60)} minute${sec > 60 ? 's' : ''} left`)

/** Splits the whole song into instruments, then works the chords out again with the bass and quiet notes to help. */
export function deepPage(s: Song) {
  const back = `#/song/${s.id}`, my = visit; let running = false
  page({ title: 'Deep listen', sub: s.title, back, foot: '<button class="main grow" id="go">Start</button>', body: `<div id="out"><p class="lead">Hear each instrument on its own.</p>
  <ol class="steps"><li><i class="f1"></i><div>Splits the song into bass, guitar and keys.</div></li><li><i class="f2"></i><div>Works the chords out again, with the bass line to help.</div></li><li><i class="f3"></i><div>Keeps the split song, so finding riffs is quicker.</div></li></ol>
  ${note('This takes a few minutes.', 'Plug in if your battery is low, close other apps, and keep this screen open. Your lesson progress and chord fixes are kept.')}</div>` })
  if (!isPhone) { $('#out').innerHTML = note('Only in the Android app.', 'A browser cannot split instruments.', 'warn'); $('#go').remove(); return }
  onLeave(() => { if (running) stopSeparating() })
  $('#go').onclick = async () => {
    $<HTMLButtonElement>('#go').disabled = true; $('#out').innerHTML = `${busy('Opening the song')}<p id="eta" class="small gap"></p>${note('Keep this screen open.', 'Leaving stops it. Your song stays as it was.')}`
    let lock: { release(): Promise<void> } | undefined; running = true
    try {
      lock = await (navigator as unknown as { wakeLock?: { request(k: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').catch(() => undefined)
      const mix = await decode(s.audio); let saved = await getStems(s.id), parts: Parts; if (my !== visit) return
      if (saved) {
        // Already split once: only the chords need working out again.
        parts = { bass: await decode(saved.bass), other: await decode(saved.other), guitar: await decode(saved.guitar) }
      } else {
        const song = await decodeStereo(s.audio); if (my !== visit) return
        parts = { bass: new Float32Array(mix.length), other: new Float32Array(mix.length), guitar: new Float32Array(mix.length) }
        const count = Math.max(1, Math.ceil((song.duration - 3) / WINDOW)), t0 = Date.now()
        for (let k = 0; k < count; k++) {
          const from = k * WINDOW, a = Math.max(0, from - EDGE), last = k === count - 1, z = last ? song.duration : Math.min(song.duration, from + WINDOW + EDGE), { left, right } = cut(song, a, z)
          const step = (p: number) => { if (my !== visit) return; const d = (k + p) / count; setBusy(d * 0.9, `Splitting the band, ${clock(from + p * (z - from))} of ${clock(song.duration)}`); if (d > 0.04) $('#eta').textContent = about((Date.now() - t0) / 1000 * (1 / d - 1) + 15) }
          // Memory freed by the last piece can take a moment to come back, so give it a second chance.
          const st = await separate(left, right, step).catch(async e => { if (my !== visit || (e as { code?: string }).code !== 'MEMORY') throw e; await new Promise(r => setTimeout(r, 4000)); return separate(left, right, step) })
          if (my !== visit) return
          const at = Math.round(from * RATE), skip = Math.round((from - a) * RATE), len = last ? mix.length - at : Math.round(WINDOW * RATE)
          for (const n of ['bass', 'other', 'guitar'] as const) parts[n].set(halfRate(st[n]).subarray(skip, skip + len), at)
        }
        $('#eta').textContent = ''; saved = { id: `${s.id}/stems`, bass: toWav(parts.bass), other: toWav(parts.other), guitar: toWav(parts.guitar) }
      }
      const was = s.analysis, now = await analyzeInWorker(mix, (p, t) => { if (my === visit) setBusy(0.9 + p * 0.1, t) }, parts); if (my !== visit) return
      // Same recording, same beats: put hand-made corrections back.
      if (was.fixed && was.beats.length === now.beats.length) { now.fixed = was.fixed; for (const i of was.fixed) { now.chords[i] = was.chords[i]; now.confidence[i] = 1 } }
      const changed = now.chords.length === was.chords.length ? now.chords.filter((c, i) => c?.root !== was.chords[i]?.root || c?.q !== was.chords[i]?.q).length / now.chords.length : 1
      s.analysis = now; await dropRiffs(s.id); await saveStems(saved); await saveSong(s); if (my !== visit) return
      $('#out').innerHTML = note('Done.', changed < 0.005 ? 'The chords were already the same. Bass notes were added.' : `${Math.round(100 * changed)}% of the song's chords were updated, and bass notes were added.`, 'good') + '<p>While playing a part, open Bass line to see every bass note. A name like G/B means G with a B in the bass.</p>'
      const g = $<HTMLButtonElement>('#go'); g.disabled = false; g.textContent = 'See the song'; g.onclick = () => go(back)
    } catch (e) { if (my === visit) { $('#out').innerHTML = note('Deep listen stopped.', `${message(e)} Your song is unchanged.`, 'warn'); const g = $<HTMLButtonElement>('#go'); g.disabled = false; g.textContent = 'Try again'; g.onclick = () => location.reload() } }
    finally { running = false; void lock?.release() }
  }
}
