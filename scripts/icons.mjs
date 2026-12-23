// Draws the app icons from public/icon.svg with the test browser. Run only when the icon changes: node scripts/icons.mjs
import { chromium } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const svg = readFileSync('public/icon.svg', 'utf8'), b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined }), p = await b.newPage()
const inner = svg.replace(/<svg[^>]*>|<\/svg>/g, ''), bg = inner.match(/<rect width="512"[^>]*>/)[0], art = inner.replace(bg, '')
const make = async (file, size, mode) => {
  const body = mode === 'fore' ? `<g transform="translate(256 256) scale(.6) translate(-256 -262)">${art}</g>` : mode === 'round' ? `<circle cx="256" cy="256" r="256" fill="#17181b"/><g transform="translate(256 256) scale(.74) translate(-256 -262)">${art}</g>` : mode === 'splash' ? `<rect width="512" height="512" fill="#17181b"/><g transform="translate(256 256) scale(.2) translate(-256 -262)">${art}</g>` : mode === 'square' ? `<rect width="512" height="512" fill="#17181b"/><g transform="translate(256 256) scale(.86) translate(-256 -262)">${art}</g>` : inner
  const u = await p.evaluate(async ([s, n]) => { const i = new Image(); i.src = 'data:image/svg+xml;base64,' + btoa(s); await i.decode(); const c = document.createElement('canvas'); c.width = c.height = n; c.getContext('2d').drawImage(i, 0, 0, n, n); return c.toDataURL('image/png') }, [`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${body}</svg>`, size])
  mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true }); writeFileSync(file, Buffer.from(u.split(',')[1], 'base64'))
}
await make('build/icon.png', 1024); await make('public/icon.png', 256)
const res = 'android/app/src/main/res'
for (const [d, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) { await make(`${res}/mipmap-${d}/ic_launcher.png`, 48 * k); await make(`${res}/mipmap-${d}/ic_launcher_round.png`, 48 * k, 'round'); await make(`${res}/mipmap-${d}/ic_launcher_foreground.png`, 108 * k, 'fore') }
await make('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', 1024, 'square')
for (const n of ['splash-2732x2732-2.png', 'splash-2732x2732-1.png', 'splash-2732x2732.png']) await make(`ios/App/App/Assets.xcassets/Splash.imageset/${n}`, 2732, 'splash')
await b.close()
