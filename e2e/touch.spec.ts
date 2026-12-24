import { Page, devices } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { OUT, expect, files, pixel, probe, screen, settle, state, test, wav } from './helpers'
const { defaultBrowserType: _, ...phone } = devices['Pixel 7']
test.use({ ...phone })
const shot = (page: Page, n: string) => page.waitForTimeout(260).then(() => page.screenshot({ path: `${OUT}/m-${n}.png` }))
const touch = async (page: Page) => { const cdp = await page.context().newCDPSession(page); return (type: string, pts: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: pts.map((p, id) => ({ ...p, id })) }) }
type Send = Awaited<ReturnType<typeof touch>>
const swipe = async (send: Send, a: { x: number; y: number }, b: { x: number; y: number }, n = 12) => { await send('touchStart', [a]); for (let i = 1; i <= n; i++) await send('touchMove', [{ x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n }]); await send('touchEnd', []) }
async function start(page: Page, name = 'Flow') {
  await page.goto('/?test'); await page.waitForSelector('.m-home'); await page.getByRole('button', { name: 'New project' }).tap(); await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByRole('button', { name: 'Create project' }).tap(); await page.getByRole('button', { name: 'Skip' }).tap(); await page.waitForFunction(() => (window as any).flip.get().screen === 'editor' && !(window as any).flip.get().tour); await settle(page)
}
const line = async (page: Page, send: Send, a: [number, number], b: [number, number]) => { const at = await screen(page); await swipe(send, at(a), at(b)); await settle(page) }

test('phone: home, new project screen, papers and canvas size', async ({ page }) => {
  await page.goto('/?test'); await page.waitForSelector('.m-home'); await shot(page, 'home-empty')
  await page.getByRole('button', { name: 'New project' }).tap(); await shot(page, 'new'); await expect(page.getByRole('button', { name: 'Create project' })).toBeDisabled()
  await page.getByRole('button', { name: 'Papers' }).tap(); await shot(page, 'papers'); await page.getByRole('button', { name: 'Blueprint' }).tap()
  await page.getByRole('button', { name: /Canvas size/ }).tap(); await shot(page, 'size'); await page.getByRole('option', { name: /Square 1080/ }).tap()
  await page.getByRole('button', { name: /Frames per second/ }).tap(); await page.locator('.m-chips').getByText('24', { exact: true }).tap(); await page.getByLabel('Name', { exact: true }).fill('Blue'); await page.getByRole('button', { name: 'Create project' }).tap(); await shot(page, 'tour'); await page.getByRole('button', { name: 'Skip' }).tap()
  expect(await state(page, '[E.project().width, E.project().height, E.project().fps]')).toEqual([1080, 1080, 24]); const c = await pixel(page, 30, 30); expect(c[2]).toBeGreaterThan(c[0] + 50)
  await page.evaluate(() => (window as any).flip.E.addFrame()); expect((await pixel(page, 30, 30, 1))[2]).toBeGreaterThan(100) // the paper stays behind every frame
  await page.locator('#m-more').tap(); await shot(page, 'menu'); await page.getByRole('button', { name: 'Project settings' }).tap(); await shot(page, 'settings'); await page.locator('.m-bgbar').getByRole('button', { name: 'Color' }).tap(); await page.getByRole('button', { name: 'Color #f4d35e' }).tap(); await page.getByRole('button', { name: 'Save changes' }).tap(); await expect.poll(() => pixel(page, 30, 30)).toEqual([244, 211, 94, 255])
  await page.getByRole('button', { name: 'Close project' }).tap(); await page.waitForSelector('.m-home'); await expect(page.locator('.tile img')).toBeVisible(); await shot(page, 'home'); await page.getByRole('button', { name: 'View options' }).tap(); await shot(page, 'view')
})
test('phone: draw, options, pinch without drawing, undo, frames', async ({ page }) => {
  await start(page); const send = await touch(page)
  await line(page, send, [200, 300], [1000, 300]); expect((await pixel(page, 600, 300))[0]).toBeLessThan(60); expect(await state(page, 'E.history.past.length')).toBe(1); await shot(page, 'draw')
  const z = await state<number>(page, 'get().view.z'), c = (await screen(page))([600, 500]); await send('touchStart', [{ x: c.x - 40, y: c.y }]); await send('touchStart', [{ x: c.x - 40, y: c.y }, { x: c.x + 40, y: c.y }]); for (let i = 1; i <= 8; i++) await send('touchMove', [{ x: c.x - 40 - i * 7, y: c.y }, { x: c.x + 40 + i * 7, y: c.y }]); await send('touchEnd', []); await settle(page)
  expect(await state<number>(page, 'get().view.z')).toBeGreaterThan(z * 1.5); expect(await state(page, 'E.history.past.length')).toBe(1); await page.getByRole('button', { name: 'Fit canvas' }).tap(); await expect.poll(() => state(page, 'get().view.z')).toBe(z)
  await send('touchStart', [{ x: c.x - 40, y: c.y }, { x: c.x + 40, y: c.y }]); await send('touchEnd', []); await expect.poll(() => state(page, 'E.history.past.length')).toBe(0); await page.getByRole('button', { name: 'Redo' }).tap(); await expect.poll(() => state(page, 'E.history.past.length')).toBe(1)
  await page.locator('[data-opt=size]').tap(); await page.getByRole('textbox', { name: 'Size' }).fill('60'); await page.keyboard.press('Enter'); await shot(page, 'size-pop'); await page.locator('[data-opt=color]').tap(); await shot(page, 'color'); await page.getByLabel('Hex color').fill('#ff0000'); await page.keyboard.press('Enter'); await page.locator('.sheet-veil').tap({ position: { x: 20, y: 20 } })
  await line(page, send, [200, 500], [1000, 500]); expect((await pixel(page, 600, 520))[0]).toBeGreaterThan(250); expect((await pixel(page, 600, 520))[1]).toBeLessThan(5)
  for (let i = 0; i < 6; i++) await page.locator('#add-frame').tap(); await expect.poll(() => state(page, 'E.length()')).toBe(7); await page.waitForTimeout(500); await shot(page, 'frames')
  const s = (await page.locator('.m-strip').boundingBox())!; await swipe(send, { x: s.x + 40, y: s.y + 30 }, { x: s.x + s.width - 10, y: s.y + 30 }, 20); await page.waitForTimeout(700); expect(await state<number>(page, 'get().frame')).toBeLessThan(5) // sliding the strip scrubs
  await page.getByRole('button', { name: 'More tools' }).tap(); await shot(page, 'tools'); await page.getByRole('button', { name: 'Smudge' }).tap(); expect(await state(page, 'get().tool')).toBe('smudge'); await expect(page.locator('[data-opt=str]')).toBeVisible()
  await page.locator('#tool-text').tap(); await page.locator('[data-opt=add]').tap(); await expect(page.getByRole('textbox', { name: 'Text', exact: true })).toBeVisible(); await shot(page, 'text')
})
test('phone: move the bars, layers, onion skin', async ({ page }) => {
  await start(page); const send = await touch(page), h = (await page.locator('.m-tools .handle').boundingBox())!; await swipe(send, { x: h.x + 15, y: h.y + 25 }, { x: h.x + 60, y: 600 }); await expect(page.locator('.mob.strip-end')).toBeVisible()
  const q = (await page.locator('.m-pal .handle').boundingBox())!; await swipe(send, { x: q.x + 30, y: q.y + 12 }, { x: 40, y: 260 }); await expect(page.locator('.m-pal.start')).toBeVisible(); await shot(page, 'moved')
  await page.locator('#m-layers').tap(); await page.getByRole('button', { name: 'Add layer' }).tap(); await shot(page, 'layers'); expect(await state(page, 'E.comp().tracks.filter(t => t.kind === "draw").length')).toBe(2); await page.locator('.sheet-veil').tap({ position: { x: 20, y: 20 } })
  await page.locator('#m-more').tap(); await page.getByRole('switch', { name: 'Onion skin' }).tap(); await page.locator('.sheet-veil').tap({ position: { x: 20, y: 20 } }); await line(page, send, [600, 100], [600, 600]); await page.getByRole('button', { name: 'Add frame at the end' }).tap(); await page.waitForTimeout(300); await shot(page, 'onion')
})
test('phone: Studio timeline, selecting, trimming, audio, movie and Movies tab', async ({ page }) => {
  await start(page, 'Ball'); const send = await touch(page); await line(page, send, [200, 300], [1000, 300]); await page.locator('#add-frame').tap(); await line(page, send, [200, 200], [1000, 600]); expect(await state(page, 'E.length()')).toBe(2); await page.locator('#m-studio').tap(); await page.waitForTimeout(400); await shot(page, 'studio')
  const b = (await page.locator('#timeline').boundingBox())!, ppf = await page.evaluate(() => JSON.parse(localStorage['flipbclip-prefs']).state.layout.ppf), X = (f: number) => b.x + f * ppf, rowY = b.y + 44 + 33 // drawing layer sits above the paper
  await page.touchscreen.tap(X(0.5), rowY); await settle(page); expect(await state(page, 'get().selClips.length')).toBe(1); await shot(page, 'picked'); await swipe(send, { x: X(1) - 6, y: rowY }, { x: X(3), y: rowY }); expect(await state(page, 'E.selectedClip().clip.dur')).toBe(3)
  await page.locator('#m-add').tap(); await shot(page, 'add'); await page.getByRole('button', { name: 'Audio', exact: true }).tap(); await files(page, () => page.getByRole('button', { name: 'Sound file' }).tap(), [wav(2)]); await page.waitForTimeout(300); await shot(page, 'audio')
  await page.getByRole('button', { name: 'Undo' }).tap(); await page.waitForTimeout(150); await page.getByRole('button', { name: 'Redo' }).tap(); await expect.poll(() => state(page, 'E.comp().tracks.some(t => t.kind === "audio")')).toBe(true)
  await page.getByRole('button', { name: 'Select', exact: true }).tap(); await page.getByRole('button', { name: 'Select beeps' }).tap(); await shot(page, 'multi'); await expect(page.locator('.m-picked')).toContainText('1 selected'); await page.getByRole('button', { name: 'Stop selecting' }).tap()
  await page.locator('#m-play').tap(); await page.waitForTimeout(700); expect(await state(page, 'get().playing')).toBe(true); await page.locator('#m-play').tap()
  await page.locator('#m-studio').tap(); await page.locator('#m-movie').tap(); await shot(page, 'movie'); await page.locator('.m-screen').getByRole('button', { name: 'Make movie' }).tap(); await expect(page.getByText('Your movie is ready')).toBeVisible({ timeout: 40000 }); await shot(page, 'ready')
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save or share' }).tap()]); await d.saveAs(`${OUT}/phone.mp4`); expect(probe(`${OUT}/phone.mp4`).streams.map((s: any) => s.codec_name).sort()).toEqual(['aac', 'h264']); execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', `${OUT}/phone.mp4`, '-f', 'null', '-'])
  await page.getByRole('button', { name: 'Close', exact: true }).tap(); await page.getByRole('button', { name: 'Close project' }).tap(); await page.getByRole('tab', { name: 'Movies' }).tap(); await expect(page.locator('.tile')).toHaveCount(1); await shot(page, 'movies'); await page.getByRole('button', { name: 'Open Ball' }).tap(); await expect(page.locator('.watch video')).toBeVisible(); await page.getByRole('button', { name: 'Close', exact: true }).tap()
  await page.getByRole('button', { name: 'Search', exact: true }).tap(); await page.getByLabel('Search projects and movies').fill('ball'); await expect(page.locator('.tile')).toHaveCount(2)
  await page.getByRole('button', { name: 'Explore' }).tap(); await shot(page, 'explore')
})
test('phone on its side', async ({ page }) => {
  await page.setViewportSize({ width: 915, height: 412 }); await start(page); const send = await touch(page); await line(page, send, [200, 200], [900, 500]); await page.locator('#add-frame').tap(); await line(page, send, [200, 500], [900, 200]); expect((await pixel(page, 550, 350))[0]).toBeLessThan(60); await page.waitForTimeout(400); await shot(page, 'land')
  await page.locator('#m-studio').tap(); await page.waitForTimeout(400); await shot(page, 'land-studio'); await page.locator('#m-more').tap(); await shot(page, 'land-menu'); await page.locator('.sheet-veil').tap({ position: { x: 20, y: 5 } }); await page.locator('#m-movie').tap(); await shot(page, 'land-movie')
})
test('projects made with the previous version survive the storage upgrade', async ({ page, errors }) => {
  await page.goto('/icon.svg'); await page.waitForTimeout(300); errors.length = 0 // the browser asks for a favicon here
  await page.evaluate(() => new Promise<void>((ok, no) => { const r = indexedDB.open('flipbclip', 1); r.onupgradeneeded = () => { const d = r.result; for (const [n, k] of [['cards', 'id'], ['docs', 'id'], ['cels', ''], ['media', ''], ['folders', 'id'], ['assets', 'id'], ['kv', '']]) d.createObjectStore(n, k ? { keyPath: k } : undefined); d.createObjectStore('snapshots', { keyPath: 'id' }).createIndex('project', 'projectId') }; r.onsuccess = () => { const t = r.result.transaction('cards', 'readwrite'); t.objectStore('cards').put({ id: 'old', name: 'Older project', description: '', width: 640, height: 360, fps: 12, frames: 24, created: 1, modified: 2, opened: 3, folderId: null, thumb: null }); t.oncomplete = () => { r.result.close(); ok() } }; r.onerror = () => no(r.error) }))
  await page.goto('/?test'); await expect(page.getByRole('button', { name: 'Open Older project' })).toBeVisible(); await page.getByRole('tab', { name: 'Movies' }).tap(); await expect(page.getByText('No movies yet')).toBeVisible()
})
