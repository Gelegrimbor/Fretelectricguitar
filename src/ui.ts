/** The one set of building blocks every screen uses: header, body, bottom bar, notes, lists, choices. */
import { esc } from './draw'
import { type Step, plan, playing } from './lesson'
import { type Song, saveSong } from './store'
import { chordName, usesFlats } from './theory'

export const app = document.getElementById('app')!
export const $ = <T extends HTMLElement = HTMLElement>(s: string) => app.querySelector<T>(s)!
export const on = (sel: string, f: (el: HTMLElement) => void) => app.querySelectorAll<HTMLElement>(sel).forEach(e => e.addEventListener('click', () => f(e)))
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
export const message = (e: unknown) => esc(String((e as Error)?.message ?? e))

/** Counts screens shown. Slow work compares it before and after to see if the player has moved on. */
export let visit = 0
let cleanup: (() => void)[] = []
export const onLeave = (f: () => void) => cleanup.push(f)
export function leave() { visit++; cleanup.forEach(f => f()); cleanup = [] }
export const go = (h: string) => { if (location.hash === h) dispatchEvent(new Event('hashchange')); else location.hash = h }

const svg = (d: string) => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
const NAV = [
  ['songs', '#/', 'Songs', '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'],
  ['add', '#/add', 'Add song', '<path d="M12 5v14M5 12h14"/>'],
  ['tuner', '#/tuner', 'Tuner', '<path d="M8 3v6a4 4 0 0 0 8 0V3M12 13v8"/>'],
]
export type Page = { title: string; sub?: string; back?: string; right?: string; body: string; foot?: string; nav?: 'songs' | 'add' | 'tuner' }
export function page(o: Page) {
  app.innerHTML = `<header>${o.back ? `<a class="btn quiet back" href="${o.back}" aria-label="Back">${svg('<path d="M15 5l-7 7 7 7"/>')}</a>` : ''}<div class="t"><h1>${esc(o.title)}</h1>${o.sub ? `<p>${esc(o.sub)}</p>` : ''}</div>${o.right ?? ''}</header>
  <main>${o.body}</main>${o.foot ? `<footer class="foot">${o.foot}</footer>` : ''}
  ${o.nav ? `<nav>${NAV.map(([k, h, l, d]) => `<a href="${h}" ${k === o.nav ? 'aria-current="page"' : ''}>${svg(d)}${l}</a>`).join('')}</nav>` : ''}`
}
/** A lesson's bottom bar: the thing to do on the left, Done on the right. Always these two, always here. */
export const lessonFoot = (action: string) => `<button class="main grow" id="go">${action}</button><button id="done">Done ✓</button>`

export type Tone = '' | 'good' | 'warn'
export const note = (title: string, text = '', tone: Tone = '') => `<div class="note ${tone}"><b>${title}</b>${text ? ` ${text}` : ''}</div>`
/** A row of choices where exactly one is picked. */
export const choices = (id: string, label: string, list: [string, string][], picked: string, scroll = false) =>
  `<div class="${scroll ? 'chips' : 'seg'}" id="${id}" role="group" aria-label="${label}">${list.map(([v, l]) => `<button data-v="${esc(v)}" aria-pressed="${v === picked}">${esc(l)}</button>`).join('')}</div>`
export function onChoice(id: string, f: (v: string) => void) {
  on(`#${id} button`, e => { app.querySelectorAll(`#${id} button`).forEach(b => b.setAttribute('aria-pressed', String(b === e))); f(e.dataset.v!) })
}
export const field = (label: string, control: string) => `<div class="field"><span>${label}</span>${control}</div>`
export const busy = (text: string) => `<p id="s" role="status" class="gap">${text}</p><div class="bar"><i id="b"></i></div>`
export function setBusy(p: number, text?: string) { const s = $('#s'), b = $('#b'); if (s && text) s.textContent = text; if (b) b.style.width = `${p * 100}%` }
export const micError = (e: unknown) => note('The microphone did not start.', `Allow it in Android Settings, Apps, Fretwise, Permissions. (${message(e)})`, 'warn')

/* ---------- Lesson steps ---------- */
export const namer = (s: Song) => { const fl = usesFlats(playing(s).key); return (c: Parameters<typeof chordName>[0]) => chordName(c, fl) }
export const stepsOf = (s: Song): Step[] => plan(s, namer(s)).flatMap(x => x.steps)
export function stepLabel(s: Song, id: string) { const all = stepsOf(s), i = all.findIndex(x => x.id === id); return i < 0 ? s.title : `Step ${i + 1} of ${all.length}` }
/** Marks a step done and moves straight on to the next unfinished one. */
export async function finish(s: Song, id: string) {
  if (!s.done.includes(id)) { s.done.push(id); await saveSong(s) }
  const n = stepsOf(s).find(x => !s.done.includes(x.id))
  location.replace(n ? n.href : `#/song/${s.id}`)
}
