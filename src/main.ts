import '@fontsource-variable/bricolage-grotesque'
import './style.css'
import { output } from './audio'
import { deepPage } from './screens/deep'
import { add, editSong, home } from './screens/library'
import { playPage } from './screens/play'
import { changePage, chordPage, strumPage, tunerPage } from './screens/practice'
import { riffPage } from './screens/riff'
import { song } from './screens/song'
import { getSong } from './store'
import { go, leave, visit } from './ui'

async function route() {
  leave(); const my = visit, [, page, id, view, a, b] = location.hash.split('/').map(decodeURIComponent)
  scrollTo(0, 0)
  if (page === 'add') return add()
  if (page === 'tuner') return tunerPage()
  if (page === 'song' && id) {
    const s = await getSong(id); if (my !== visit) return
    if (!s) return go('#/')
    switch (view) {
      case 'edit': return editSong(s)
      case 'deep': return deepPage(s)
      case 'tune': return tunerPage(s)
      case 'chord': return chordPage(s, a)
      case 'change': return changePage(s, a, b)
      case 'strum': return strumPage(s)
      case 'play': return playPage(s, a)
      case 'riff': return riffPage(s, a, b)
      default: return song(s)
    }
  }
  return home()
}
window.addEventListener('hashchange', () => void route())
document.addEventListener('pointerdown', () => output(), { once: true })
void navigator.storage?.persist?.()
void route()
