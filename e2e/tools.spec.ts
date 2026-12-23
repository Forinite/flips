import { execFileSync } from 'node:child_process'
import { OUT, create, draw, expect, exportFile, pixel, probe, screen, settle, state, test, wav } from './helpers'
const size = async (page: any, n: string) => { await page.locator('.slider', { hasText: /^Size/ }).locator('input').first().fill(n); await page.keyboard.press('Enter') }

test('mirror, ruler and shift-lines guide the pen', async ({ page }) => {
  await create(page, { size: 'HD' }); await size(page, '20')
  await page.keyboard.press('Shift+m'); await draw(page, [[200, 200], [200, 400]]); expect((await pixel(page, 1080, 300))[0]).toBeLessThan(60); await page.keyboard.press('Shift+m')
  await page.keyboard.press('r'); await draw(page, [[700, 366], [760, 352], [900, 372]]); await page.keyboard.press('r') // wobbly, close to the ruler through the middle
  for (const x of [720, 800, 880]) { expect((await pixel(page, x, 360))[0]).toBeLessThan(60); expect((await pixel(page, x, 376))[0]).toBe(255) }
  await page.keyboard.down('Shift'); await draw(page, [[300, 550], [500, 600], [700, 552]]); await page.keyboard.up('Shift'); expect((await pixel(page, 500, 550))[0]).toBeLessThan(60); expect((await pixel(page, 500, 600))[0]).toBe(255)
})
test('blur softens and smudge drags color', async ({ page }) => {
  await create(page, { size: 'HD' }); await page.evaluate(() => { const { E } = (window as any).flip, t = E.targetCel(); E.paint('x', t.clip.celId, { x: 200, y: 200, w: 300, h: 300 }, (s: any) => { s.ctx.fillStyle = '#000'; s.ctx.fillRect(200, 200, 300, 300) }, t.next) })
  expect((await pixel(page, 540, 350))[0]).toBe(255); await page.keyboard.press('Shift+s'); await draw(page, [[460, 350], [640, 350]], 20); expect((await pixel(page, 540, 350))[0]).toBeLessThan(200)
  await page.keyboard.press('Shift+b'); await draw(page, [[200, 260], [200, 460], [200, 260]], 20); const e = (await pixel(page, 204, 380))[0]; expect(e).toBeGreaterThan(20); expect(e).toBeLessThan(235)
})
test('handles scale, turn and bend a clip without touching its pixels', async ({ page }) => {
  await create(page, { size: 'Sprite 512' }); await page.evaluate(() => { const { E } = (window as any).flip, t = E.targetCel(); E.paint('x', t.clip.celId, { x: 0, y: 0, w: 512, h: 512 }, (s: any) => { s.ctx.fillStyle = '#f00'; s.ctx.fillRect(0, 0, 512, 512) }, t.next) })
  const cel = await state(page, 'E.cels.rev(E.comp().tracks[0].clips[0].celId)'); await page.keyboard.press('v'); const at = await screen(page), c = at([256, 256]); await page.mouse.click(c.x, c.y)
  await draw(page, [[512, 512], [384, 384]], 8); const t = await state<any>(page, 'E.selectedClip().clip.tf'); expect(t.sx).toBeCloseTo(0.75, 1); expect((await pixel(page, 440, 440))[1]).toBe(255); expect((await pixel(page, 100, 100))[1]).toBeLessThan(5)
  await page.keyboard.press('Shift+v'); await draw(page, [[0, 0], [120, 120]], 8); expect(await state(page, '!!E.selectedClip().clip.tf.corners')).toBe(true); expect((await pixel(page, 40, 40))[1]).toBe(255); expect((await pixel(page, 200, 200))[1]).toBeLessThan(5)
  expect(await state(page, 'E.cels.rev(E.comp().tracks[0].clips[0].celId)')).toBe(cel); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await expect.poll(async () => (await pixel(page, 440, 440))[1]).toBeLessThan(5)
})
test('timeline: drag a clip, drag an edge, collapse a track', async ({ page }) => {
  await create(page, { size: 'Sprite 256' }); for (let i = 0; i < 4; i++) { if (i) await page.keyboard.press('n'); await draw(page, [[20 + i * 60, 50], [20 + i * 60, 200]]) }
  await page.keyboard.press('w'); await settle(page); const b = (await page.locator('#timeline').boundingBox())!, X = (f: number) => b.x + f * 22, y = b.y + 47, ids = () => state<string[]>(page, 'E.comp().tracks[0].clips.map(c => c.celId)'), a = await ids()
  await page.mouse.move(X(0.5), y); await page.mouse.down(); await page.mouse.move(X(2.9), y, { steps: 8 }); await page.mouse.up(); expect(await ids()).not.toEqual(a); expect((await ids()).sort()).toEqual([...a].sort()); expect(await state(page, 'E.length()')).toBe(4)
  await page.keyboard.press('Control+z'); await expect.poll(ids).toEqual(a)
  await page.mouse.move(X(1) - 3, y); await page.mouse.down(); await page.mouse.move(X(4), y, { steps: 8 }); await page.mouse.up(); expect(await state(page, 'E.comp().tracks[0].clips.map(c => c.start + ":" + c.dur)')).toEqual(['0:4', '4:1', '5:1', '6:1'])
  await page.mouse.click(X(5.5), y, { button: 'right' }); await expect(page.getByRole('menuitem', { name: /Reuse drawing/ })).toBeVisible(); await page.getByRole('menuitem', { name: /^Delete/ }).click(); expect(await state(page, 'E.length()')).toBe(6)
  await page.getByRole('button', { name: 'Collapse Layer 1' }).click(); expect(await state(page, 'E.comp().tracks[0].collapsed')).toBe(true)
})
test('MP4 still exports with sound when the device has no video or AAC encoder', async ({ page }) => {
  await page.addInitScript(() => { delete (window as any).VideoEncoder; delete (window as any).AudioEncoder })
  await create(page, { size: 'Sprite 256', fps: 12 }); await draw(page, [[20, 20], [200, 200]]); await page.keyboard.press('n'); await draw(page, [[200, 20], [20, 200]]); await page.evaluate(() => (window as any).flip.E.hold(10))
  const [c] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Import image, video or sound' }).click()]); await c.setFiles([wav(1)]); await expect.poll(() => state(page, 'E.comp().tracks.length')).toBe(2)
  await page.keyboard.press('Control+e'); const f = await exportFile(page, 'fallback.mp4'), i = probe(f); expect(i.streams.map((s: any) => s.codec_name).sort()).toEqual(['aac', 'h264']); expect(+i.streams.find((s: any) => s.codec_type === 'video').nb_read_frames).toBe(12); execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', f, '-f', 'null', '-'])
})
test('typing in a field never triggers shortcuts, and shortcuts can be changed', async ({ page }) => {
  await create(page, { size: 'HD', name: 'x' }); await page.locator('.pname').click(); await page.getByLabel('Name').fill(''); await page.keyboard.type('Beg vet'); expect(await state(page, 'get().tool')).toBe('brush'); await page.getByRole('button', { name: 'Apply' }).click(); await expect(page.locator('.pname')).toContainText('Beg vet')
  await page.keyboard.press('F1'); await page.locator('.keys div', { hasText: /^Fill/ }).getByRole('button').click(); await page.keyboard.press('k'); await page.getByRole('button', { name: 'Done' }).click(); await page.keyboard.press('k'); expect(await state(page, 'get().tool')).toBe('fill'); await page.screenshot({ path: `${OUT}/fill.png` })
})
