// Draws the launcher icon (a power chord on a fretboard) at every Android size.
const { chromium } = require('playwright'), fs = require('fs')
const art = `<g stroke="#f3eedf" stroke-width="2.2">${[36, 48, 60, 72].map(x => `<path d="M${x} 30V78"/>`).join('')}</g><g stroke="#4a6158" stroke-width="2.2"><path d="M36 46H72M36 62H72M36 78H72"/></g><path d="M34.5 30H73.5" stroke="#f3eedf" stroke-width="5"/><circle cx="36" cy="38" r="6.5" fill="#ffd166"/><circle cx="48" cy="70" r="6.5" fill="#7cc7ff"/><circle cx="60" cy="70" r="6.5" fill="#ff7d5c"/>`
;(async () => {
  const b = await chromium.launch(), p = await b.newPage()
  const draw = async (file, size, body, box) => { await p.setViewportSize({ width: size, height: size }); await p.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" style="display:block" width="${size}" height="${size}" viewBox="${box}">${body}</svg>`); await p.screenshot({ path: file, omitBackground: true }) }
  for (const [d, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
    const dir = `android/app/src/main/res/mipmap-${d}`; if (!fs.existsSync(dir)) continue
    await draw(`${dir}/ic_launcher_foreground.png`, 108 * k, art, '0 0 108 108')
    await draw(`${dir}/ic_launcher.png`, 48 * k, `<rect x="18" y="18" width="72" height="72" rx="16" fill="#0f1a17"/>${art}`, '16 16 76 76')
    await draw(`${dir}/ic_launcher_round.png`, 48 * k, `<circle cx="54" cy="54" r="37" fill="#0f1a17"/>${art}`, '16 16 76 76')
  }
  await b.close()
})()
