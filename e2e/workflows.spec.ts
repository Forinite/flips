import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { OUT, click, create, draw, expect, exportFile, files, pixel, probe, settle, state, test, wav } from './helpers'

/** Overlapping soft edges can round a channel by one. */
const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThanOrEqual(2))

test('drawing: draw, change color, erase, undo, redo, save, reopen', async ({ page }) => {
  await create(page, { size: 'HD', name: 'Drawing test' })
  await draw(page, [[200, 200], [600, 200]])
  expect((await pixel(page, 400, 200))[0]).toBeLessThan(60)
  await page.getByLabel('Hex color').fill('#ff0000'); await page.keyboard.press('Enter')
  await draw(page, [[200, 400], [600, 400]])
  expect(await pixel(page, 400, 400)).toEqual([255, 0, 0, 255])
  await page.keyboard.press('e'); await draw(page, [[400, 330], [400, 470]])
  expect(await pixel(page, 400, 400)).toEqual([255, 255, 255, 255])
  await page.keyboard.press('Control+z'); await settle(page)
  await expect.poll(() => pixel(page, 400, 400)).toEqual([255, 0, 0, 255])
  await page.keyboard.press('Control+Shift+z')
  await expect.poll(() => pixel(page, 400, 400)).toEqual([255, 255, 255, 255])
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)
  await page.keyboard.press('Control+s'); await expect(page.locator('.save.saved')).toBeVisible()
  await page.getByRole('button', { name: 'Home' }).click(); await page.waitForSelector('.home')
  await expect(page.locator('.card .thumb img')).toBeVisible()
  await page.getByRole('button', { name: 'Open Drawing test' }).click(); await page.waitForSelector('.editor')
  await expect.poll(() => pixel(page, 400, 400)).toEqual([255, 0, 0, 255])
  expect((await pixel(page, 400, 200))[0]).toBeLessThan(60)
})

test('fill closes gaps, respects tolerance and leaves no fringe', async ({ page }) => {
  await create(page, { size: 'HD' })
  await page.keyboard.press('u'); await page.locator('.seg').getByRole('radio', { name: 'Rectangle' }).click()
  await draw(page, [[300, 200], [700, 500]])
  await page.keyboard.press('e'); await draw(page, [[500, 200], [501, 200]]) // cut a hole in the top edge
  await page.getByLabel('Color', { exact: true }).click(); await page.keyboard.press('g')
  await page.getByLabel('Hex color').fill('#00aa00'); await page.keyboard.press('Enter')
  await click(page, 500, 350)
  expect(await pixel(page, 900, 600)).toEqual([0, 170, 0, 255]) // leaks without gap closing
  await page.keyboard.press('Control+z'); await settle(page)
  await page.locator('.slider', { hasText: 'Close gaps' }).locator('input').first().fill('40'); await page.keyboard.press('Enter')
  await click(page, 500, 350)
  expect(await pixel(page, 900, 600)).toEqual([255, 255, 255, 255])
  expect(await pixel(page, 350, 450)).toEqual([0, 170, 0, 255])
  // walk from the fill to the outline: nothing lighter than the fill may show between them
  for (let x = 296; x < 312; x++) expect((await pixel(page, x, 350))[0], `x=${x}`).toBeLessThan(80)
})

test('animation: frames, duplicate, onion skin, playback timing, fps, GIF', async ({ page }) => {
  await create(page, { size: 'Sprite 256', fps: 12 })
  for (let i = 0; i < 5; i++) { if (i) await page.keyboard.press('n'); await draw(page, [[30 + i * 40, 60], [30 + i * 40, 200]]) }
  expect(await state(page, 'E.length()')).toBe(5)
  await page.keyboard.press('Control+d'); await draw(page, [[20, 230], [230, 230]])
  expect(await state(page, 'E.length()')).toBe(6)
  expect((await pixel(page, 190, 130))[0]).toBeLessThan(80)      // kept from the duplicated frame
  expect((await pixel(page, 120, 230, 4))[0]).toBe(255)          // and the original is untouched
  await page.keyboard.press('='); await page.keyboard.press('=') // hold it for three frames
  expect(await state(page, 'E.length()')).toBe(8)
  await page.keyboard.press('o'); await settle(page)
  expect((await pixel(page, 150, 130))[0]).toBe(255) // onion skins never reach the finished picture
  await page.locator('.fps input').fill('24'); await page.keyboard.press('Enter')
  const run = await page.evaluate(async () => { const { E, get } = (window as any).flip; const seen: [number, number][] = []; E.goTo(0); E.play(); let last = -1; const t0 = performance.now(); while (performance.now() - t0 < 2500) { const f = get().frame; if (f !== last) { seen.push([performance.now(), f]); last = f } await new Promise(r => setTimeout(r, 2)) } E.pause(); const s = seen.slice(3); return { fps: (s.length - 1) / ((s[s.length - 1][0] - s[0][0]) / 1000), order: s.map(x => x[1]) } })
  expect(run.fps).toBeGreaterThan(22.5); expect(run.fps).toBeLessThan(25.5)
  for (let i = 1; i < run.order.length; i++) expect(run.order[i]).toBe((run.order[i - 1] + 1) % 8)
  await page.keyboard.press('Control+e'); await page.locator('.modal').getByRole('radio', { name: 'GIF' }).click()
  const f = await exportFile(page, 'anim.gif'), info = probe(f)
  expect(info.streams[0].width).toBe(256)
  expect(Math.abs(+info.format.duration - 8 / 24)).toBeLessThan(0.03)
})

test('layers: independent content, reorder, hide, lock, opacity, merge, undo', async ({ page }) => {
  await create(page, { size: 'HD' })
  await page.getByLabel('Hex color').fill('#ff0000'); await page.keyboard.press('Enter'); await page.keyboard.press('Shift+b'); await page.keyboard.press('b')
  await page.locator('.brushes').getByText('Pen', { exact: true }).click(); await page.locator('.slider', { hasText: /^Size/ }).locator('input').first().fill('60'); await page.keyboard.press('Enter')
  await draw(page, [[200, 300], [900, 300]])
  await page.getByRole('button', { name: 'Add layer' }).click()
  await page.getByLabel('Hex color').fill('#0000ff'); await page.keyboard.press('Enter')
  await draw(page, [[500, 100], [500, 500]])
  near(await pixel(page, 500, 300), [0, 0, 255, 255])
  await page.locator('[data-layer="Layer 2"]').dragTo(page.locator('[data-layer="Layer 1"]'), { targetPosition: { x: 80, y: 34 } })
  await expect.poll(async () => (await pixel(page, 500, 300))[0]).toBeGreaterThan(250)
  await page.getByRole('button', { name: 'Hide Layer 1' }).click(); await expect.poll(async () => (await pixel(page, 500, 300))[0]).toBeLessThan(5)
  await page.getByRole('button', { name: 'Show Layer 1' }).click()
  await page.getByRole('button', { name: 'Lock Layer 1' }).click(); await page.locator('[data-layer="Layer 1"]').click()
  await draw(page, [[200, 600], [900, 600]]); await expect(page.locator('.toasts')).toContainText('locked'); expect(await pixel(page, 500, 600)).toEqual([255, 255, 255, 255])
  await page.getByRole('button', { name: 'Unlock Layer 1' }).click()
  await page.evaluate(() => { const { E } = (window as any).flip; E.setTrack(E.activeTrack().id, { opacity: 0.5 }, 'Change layer opacity') })
  const mix = await pixel(page, 500, 300); expect(mix[0]).toBeGreaterThan(120); expect(mix[2]).toBeGreaterThan(120)
  await page.getByRole('button', { name: /Merge down/ }).click(); await expect.poll(() => state(page, 'E.comp().tracks.length')).toBe(1)
  const after = await pixel(page, 500, 300); mix.forEach((v, i) => expect(Math.abs(v - after[i])).toBeLessThan(3))
  await page.keyboard.press('Control+z'); await expect.poll(() => state(page, 'E.comp().tracks.length')).toBe(2)
  const back = await pixel(page, 500, 300); expect(back).toEqual(mix)
})

test('blend modes, clipping mask, alpha lock and effects change the picture', async ({ page }) => {
  await create(page, { size: 'Sprite 512' })
  const run = (js: string) => page.evaluate(js)
  await run(`(() => { const { E } = flip; const put = (c, r) => { const t = E.targetCel(); E.paint('x', t.clip.celId, r, s => { s.ctx.fillStyle = c; s.ctx.fillRect(r.x, r.y, r.w, r.h) }, t.next ?? undefined) }; window.put = put; put('#ffcc00', { x: 100, y: 100, w: 200, h: 200 }); E.addTrack(); put('#00ffff', { x: 200, y: 200, w: 200, h: 200 }) })()`)
  const mode = async (b: string) => { await run(`flip.E.setTrack(flip.E.activeTrack().id, { blend: '${b}' }, 'b')`); return pixel(page, 250, 250) }
  expect(await mode('multiply')).toEqual([0, 204, 0, 255]); expect(await mode('screen')).toEqual([255, 255, 255, 255]); expect(await mode('add')).toEqual([255, 255, 255, 255]); expect(await mode('darken')).toEqual([0, 204, 0, 255]); expect(await mode('lighten')).toEqual([255, 255, 255, 255]); expect(await mode('difference')).toEqual([255, 51, 255, 255]); await mode('normal')
  await run(`flip.E.setTrack(flip.E.activeTrack().id, { clipping: true }, 'c')`)
  expect(await pixel(page, 250, 250)).toEqual([0, 255, 255, 255]); expect(await pixel(page, 350, 350)).toEqual([255, 255, 255, 255])
  await run(`flip.E.setTrack(flip.E.activeTrack().id, { clipping: false, alphaLock: true }, 'c')`)
  await page.getByLabel('Hex color').fill('#ff00ff'); await page.keyboard.press('Enter'); await draw(page, [[150, 350], [450, 350]])
  expect(await pixel(page, 300, 350)).toEqual([255, 0, 255, 255]); expect(await pixel(page, 440, 350)).toEqual([255, 255, 255, 255])
  await run(`flip.E.setFx(flip.E.activeTrack().id, { outline: 10, outlineColor: '#000000' })`); expect((await pixel(page, 405, 250))[0]).toBeLessThan(40)
  await run(`flip.E.setFx(flip.E.activeTrack().id, { outline: 0, blur: 30 })`); const b = await pixel(page, 400, 250); expect(b[0]).toBeGreaterThan(60); expect(b[0]).toBeLessThan(200)
})

test('groups: group, rename, edit inside, nest, move, transform, undo inside', async ({ page }) => {
  await create(page, { size: 'Sprite 512', fps: 12 })
  await page.keyboard.press('w')
  for (let i = 0; i < 4; i++) { if (i) await page.keyboard.press('n'); await draw(page, [[100 + i * 80, 100], [100 + i * 80, 300]]) }
  await page.evaluate(() => { const { E } = (window as any).flip; E.selectClips(E.comp().tracks[0].clips.slice(1, 3).map((c: any) => c.id)); E.groupSelection() })
  expect(await state(page, `E.comp().tracks[0].clips.map(c => c.kind + c.start + ':' + c.dur)`)).toEqual(['cel0:1', 'group1:2', 'cel3:1'])
  await page.evaluate(() => { const { E } = (window as any).flip; E.renameGroup(E.selectedClip().clip.compId, 'Scene 1'); E.goTo(1, { keep: true }) })
  await page.getByRole('button', { name: 'Open group' }).click(); await expect(page.locator('.crumbs')).toContainText('Scene 1')
  await draw(page, [[50, 450], [450, 450]])
  await page.getByRole('button', { name: 'Close group' }).click()
  expect((await pixel(page, 250, 450, 1))[0]).toBeLessThan(60); expect((await pixel(page, 250, 450, 2))[0]).toBe(255) // only the edited frame, seen from outside
  await page.evaluate(() => { const { E } = (window as any).flip; E.groupSelection(); E.renameGroup(E.selectedClip().clip.compId, 'Act'); E.openGroup(E.selectedClip().clip.id); E.selectClips([E.comp().tracks[0].clips[0].id]); E.openGroup(E.comp().tracks[0].clips[0].id) })
  await expect(page.locator('.crumbs')).toContainText('Main animation'); await expect(page.locator('.crumbs')).toContainText('Act'); await expect(page.locator('.crumbs')).toContainText('Scene 1')
  await draw(page, [[50, 480], [450, 480]]); await page.locator('.crumbs').getByRole('button', { name: 'Main animation' }).click()
  expect((await pixel(page, 250, 480, 1))[0]).toBeLessThan(60)
  await page.keyboard.press('Control+z'); await expect(page.locator('.crumbs')).toContainText('Scene 1') // undo goes to where the change was
  await expect.poll(async () => (await pixel(page, 250, 480, 1))[0]).toBe(255)
  await page.locator('.crumbs').getByRole('button', { name: 'Main animation' }).click()
  const r = await page.evaluate(() => { const { E } = (window as any).flip, g = () => E.comp().tracks[0].clips.find((c: any) => c.kind === 'group'), a = g(); E.setTf(a.id, { ...a.tf, x: 60 }); const b = g(); E.setClip(b.id, { loop: 'loop' }, 'l'); E.setHold(b.id, 6); const c = g(); return { start: [a.start, b.start, c.start], x: [a.tf.x, b.tf.x, c.tf.x], len: E.length() } })
  expect(r.start).toEqual([1, 1, 1]); expect(r.x).toEqual([0, 60, 60]); expect(r.len).toBe(8)
  expect((await pixel(page, 240, 200, 1))[0]).toBeLessThan(60); expect((await pixel(page, 240, 200, 3))[0]).toBeLessThan(60) // moved in space, and looping
  await page.evaluate(() => { const { E } = (window as any).flip; E.ungroup(E.comp().tracks[0].clips.find((c: any) => c.kind === 'group').id) }); expect((await pixel(page, 240, 200, 3))[0]).toBeLessThan(60)
})

test('audio: import, volume, trim, split, stays in sync, exports to MP4', async ({ page }) => {
  await create(page, { size: 'Sprite 256', fps: 24, name: 'Sound test' }); await draw(page, [[20, 20], [200, 200]])
  await page.evaluate(() => (window as any).flip.E.setHold((window as any).flip.E.comp().tracks[0].clips[0].id, 72))
  const w = wav(4); await files(page, () => page.getByRole('button', { name: 'Import image, video or sound' }).click(), [w])
  expect(await state(page, `E.comp().tracks.at(-1).clips[0].dur`)).toBe(96)
  await page.keyboard.press('w'); await settle(page); await page.screenshot({ path: `${OUT}/audio-studio.png` })
  await page.evaluate(() => { const { E } = (window as any).flip, c = E.comp().tracks.at(-1).clips[0]; E.setClip(c.id, { volume: 0.5 }, 'v'); E.goTo(24, { keep: true }); E.trimTo('start'); E.goTo(48, { keep: true }); E.splitAt() })
  expect(await state(page, `E.comp().tracks.at(-1).clips.map(c => [c.start, c.dur, c.offset])`)).toEqual([[24, 24, 24], [48, 48, 48]])
  const drift = await page.evaluate(async () => { const { E, get } = (window as any).flip; E.goTo(0); E.play(); await new Promise(r => setTimeout(r, 900)); const a = performance.now(), f = get().frame; await new Promise(r => setTimeout(r, 1500)); const d = (get().frame - f) - (performance.now() - a) / 1000 * 24; const late = E.player.stats; E.pause(); return { d, late } })
  expect(Math.abs(drift.d)).toBeLessThan(2.1)
  await page.keyboard.press('Control+e'); const f = await exportFile(page, 'sound.mp4'), i = probe(f), v = i.streams.find((s: any) => s.codec_type === 'video'), a = i.streams.find((s: any) => s.codec_type === 'audio')
  expect(v.codec_name).toBe('h264'); expect(+v.nb_read_frames).toBe(72); expect(v.avg_frame_rate).toBe('24/1'); expect(a.codec_name).toBe('aac'); expect(Math.abs(+a.duration - 3)).toBeLessThan(0.1)
  // The beep trimmed to frame 24 has to be heard at exactly one second.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', f, '-ac', '1', '-ar', '8000', '-f', 's16le', `${OUT}/s.raw`]); const raw = readFileSync(`${OUT}/s.raw`), s = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1), first = s.findIndex(x => Math.abs(x) > 1500)
  expect(Math.abs(first / 8000 - 1)).toBeLessThan(0.05); expect(Math.max(...s.map(Math.abs))).toBeLessThan(12500)
})

test('video: import, scrub, rotoscope over it, hide it, play', async ({ page }) => {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=24:d=2', '-f', 'lavfi', '-i', 'sine=440:d=2', '-c:v', 'libvpx', '-b:v', '1M', '-c:a', 'libopus', '-shortest', `${OUT}/ref.webm`])
  await create(page, { size: 'Sprite 512', fps: 12 }); await files(page, () => page.getByRole('button', { name: 'Import image, video or sound' }).click(), [`${OUT}/ref.webm`])
  expect(await state(page, `E.comp().tracks[0].kind + E.comp().tracks[0].clips[0].dur`)).toBe('video24')
  const a = await pixel(page, 256, 256, 0), seen = new Set<string>(); for (const f of [0, 6, 12, 18, 23]) seen.add(await page.evaluate(async f => { const { E } = (window as any).flip, p = E.project(), b = await E.frames.get(p, p.comps[p.rootId], f, 64, 64), g = new OffscreenCanvas(64, 64).getContext('2d')!; g.drawImage(b, 0, 0); return [...g.getImageData(0, 0, 64, 64).data].reduce((h, v) => (h * 31 + v) | 0, 7).toString() }, f)); expect(seen.size).toBe(5); void a
  await page.evaluate(() => (window as any).flip.E.goTo(6)); await page.keyboard.press('b'); await draw(page, [[100, 256], [400, 256]]); await page.evaluate(() => (window as any).flip.E.goTo(7)); await draw(page, [[100, 300], [400, 300]])
  expect(await state(page, `E.activeTrack().kind + E.activeTrack().clips.map(c => c.start)`)).toBe('draw6,7')
  await page.evaluate(() => { const { E } = (window as any).flip, t = E.comp().tracks[0]; E.setTrack(t.id, { visible: false }, 'Hide') })
  expect(await pixel(page, 256, 100, 6)).toEqual([255, 255, 255, 255]); expect((await pixel(page, 256, 256, 6))[0]).toBeLessThan(60)
  await page.keyboard.press(' '); await page.waitForTimeout(500); expect(await state(page, 'get().playing')).toBe(true); await page.keyboard.press(' ')
})

test('exports: PNG sequence keeps transparency, off-canvas art stays out, sprite sheet metadata', async ({ page }) => {
  await create(page, { size: 'Sprite 256', fps: 10, name: 'Sprites' })
  await page.evaluate(() => { const { E } = (window as any).flip, p = E.project(); E.setProject({ background: { ...p.background, transparent: true } }) })
  for (let i = 0; i < 3; i++) { if (i) await page.keyboard.press('n'); await draw(page, [[-60, 40 + i * 60], [300, 40 + i * 60]]) }
  await page.keyboard.press('='); await page.keyboard.press('Control+e'); const m = page.locator('.modal'); await m.getByRole('radio', { name: 'PNG frames' }).click()
  const z = unzipSync(readFileSync(await exportFile(page, 'seq.zip'))), names = Object.keys(z); expect(names).toEqual(['Sprites_0001.png', 'Sprites_0002.png', 'Sprites_0003.png', 'Sprites_0004.png'])
  writeFileSync(`${OUT}/f1.png`, z[names[0]]); const px = execFileSync('ffmpeg', ['-v', 'error', '-i', `${OUT}/f1.png`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1e8 }); expect(px.length).toBe(256 * 256 * 4); expect(px[(200 * 256 + 100) * 4 + 3]).toBe(0); expect(px[(40 * 256 + 100) * 4 + 3]).toBe(255)
  await m.getByRole('radio', { name: 'Sprite sheet' }).click(); await m.getByLabel('Cell width').fill('64'); await m.getByLabel('Cell height').fill('64'); await m.getByLabel('Columns').fill('2'); await m.getByLabel('Padding').fill('2'); await page.keyboard.press('Enter')
  const s = unzipSync(readFileSync(await exportFile(page, 'sheet.zip'))), meta = JSON.parse(new TextDecoder().decode(s['Sprites.json'])); expect(meta.width).toBe(134); expect(meta.frames.length).toBe(3); expect(meta.frames[2]).toMatchObject({ x: 2, y: 68, durationMs: 200 })
})

test('selection: lasso, move, scale, copy, paste, invert and delete', async ({ page }) => {
  await create(page, { size: 'HD' }); await page.locator('.slider', { hasText: /^Size/ }).locator('input').first().fill('40'); await page.keyboard.press('Enter'); await draw(page, [[300, 300], [360, 300]])
  await page.keyboard.press('m'); await page.locator('.seg').getByRole('radio', { name: 'Rectangle' }).click(); await draw(page, [[260, 260], [400, 340]]); expect(await state(page, '!!get().selection')).toBe(true)
  await draw(page, [[330, 300], [730, 400]], 10); await page.keyboard.press('Escape'); await settle(page)
  expect(await pixel(page, 330, 300)).toEqual([255, 255, 255, 255]); expect((await pixel(page, 730, 400))[0]).toBeLessThan(60)
  await page.keyboard.press('Control+z'); await expect.poll(async () => (await pixel(page, 330, 300))[0]).toBeLessThan(60); expect(await pixel(page, 730, 400)).toEqual([255, 255, 255, 255])
  await draw(page, [[260, 260], [400, 340]]); await page.keyboard.press('Control+c'); await page.waitForTimeout(150); await page.keyboard.press('Control+Shift+i'); await page.keyboard.press('Delete'); await settle(page); expect((await pixel(page, 330, 300))[0]).toBeLessThan(60)
  await page.keyboard.press('Escape'); await page.keyboard.press('n'); await page.keyboard.press('Control+v'); await expect.poll(async () => (await pixel(page, 330, 300, 1))[0]).toBeLessThan(60)
})

test('text, images, perspective and library', async ({ page }) => {
  await create(page, { size: 'HD' }); await page.keyboard.press('t'); await click(page, 300, 300); const area = page.getByRole('textbox', { name: 'Text', exact: true }); await expect(area).toBeFocused(); await page.keyboard.type('bBgv'); expect(await state(page, 'get().tool')).toBe('move'); expect(await state(page, `E.selectedClip().clip.text.value`)).toBe('bBgv')
  await area.blur(); await page.screenshot({ path: `${OUT}/text.png` }); const ink = () => page.evaluate(async () => { const { E } = (window as any).flip, p = E.project(), b = await E.frames.get(p, p.comps[p.rootId], 0, 1280, 720), g = new OffscreenCanvas(1280, 720).getContext('2d')!; g.drawImage(b, 0, 0); const d = g.getImageData(0, 0, 1280, 720).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++; return n }); const before = await ink(); expect(before).toBeGreaterThan(1000)
  await page.evaluate(() => { const { E } = (window as any).flip, c = E.selectedClip().clip; E.setTf(c.id, { ...c.tf, corners: [0, 0, 0, 30, 0, -30, 0, 0] }) }); const bent = await ink(); expect(bent).toBeLessThan(before); expect(bent).toBeGreaterThan(before * 0.4)
  await page.evaluate(async () => { const { E } = (window as any).flip; await E.bakeTransform(E.selectedClip().clip.id) }); expect(Math.abs(await ink() - bent)).toBeLessThan(bent * 0.03)
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x00ff00:s=200x100', '-frames:v', '1', `${OUT}/green.png`]); await files(page, () => page.getByRole('button', { name: 'Import image, video or sound' }).click(), [`${OUT}/green.png`]); near(await pixel(page, 640, 360), [0, 255, 0, 255])
  await draw(page, [[640, 360], [840, 460]], 8); await expect.poll(async () => (await pixel(page, 840, 460))[0]).toBeLessThan(5)
  await page.getByRole('button', { name: 'Save to library' }).click(); await page.getByRole('button', { name: 'Library', exact: true }).click(); await expect(page.locator('.asset')).toHaveCount(1); await page.locator('.asset button').first().click(); await expect.poll(() => state(page, `E.comp().tracks.filter(t => t.kind === 'image').length`)).toBe(2)
})

test('Magic Cut separates a subject', async ({ page }) => {
  await create(page, { size: 'HD' })
  await page.evaluate(async () => { const { E, DB } = (window as any).flip, c = new OffscreenCanvas(400, 300), g = c.getContext('2d')!; const l = g.createLinearGradient(0, 0, 400, 300); l.addColorStop(0, '#9fc4dc'); l.addColorStop(1, '#6f9a6a'); g.fillStyle = l; g.fillRect(0, 0, 400, 300); g.fillStyle = '#c8402f'; g.beginPath(); g.ellipse(200, 150, 80, 60, 0.3, 0, 7); g.fill(); const b = await c.convertToBlob(), m = await E.media.add(b, 'photo', 'image'); await DB.putMedia(m.id, b); E.placeMedia(m) })
  await page.getByRole('button', { name: 'Magic Cut', exact: true }).click(); const cv = page.locator('.cut-stage canvas'), b = (await cv.boundingBox())!; await page.mouse.move(b.x + b.width * 0.22, b.y + b.height * 0.2); await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.78, b.y + b.height * 0.8, { steps: 5 }); await page.mouse.up()
  await expect(page.getByRole('button', { name: 'Add to cutouts' })).toBeEnabled({ timeout: 20000 }); await page.waitForTimeout(200); await page.screenshot({ path: `${OUT}/cutout.png` }); await page.getByRole('button', { name: 'Add to cutouts' }).click(); await page.getByRole('button', { name: 'Place on canvas' }).click(); await expect(page.locator('.modal')).toHaveCount(0)
  const size = await state<{ width: number; height: number }>(page, `(() => { const m = E.project().media[E.selectedClip().clip.mediaId]; return { width: m.width, height: m.height } })()`); expect(Math.abs(size.width - 158)).toBeLessThan(14); expect(Math.abs(size.height - 126)).toBeLessThan(14)
})

test('project file round trip, versions, duplicate and crash recovery', async ({ page }) => {
  await create(page, { size: 'Sprite 256', name: 'Backup' }); await draw(page, [[20, 100], [230, 100]]); await page.keyboard.press('Control+s'); await expect(page.locator('.save.saved')).toBeVisible(); await draw(page, [[20, 200], [230, 200]]); await page.keyboard.press('Control+s'); await expect(page.locator('.save.saved')).toBeVisible()
  await page.locator('.pname').click(); await page.getByRole('button', { name: 'Earlier versions' }).click(); await page.locator('.list li').nth(1).getByRole('button').click(); await expect.poll(async () => (await pixel(page, 120, 200))[0]).toBe(255); expect((await pixel(page, 120, 100))[0]).toBeLessThan(80)
  await page.goto('/?test'); await expect(page.locator('.toasts')).toContainText('closed while'); await page.locator('.toasts button').click(); await page.waitForSelector('.editor'); await expect.poll(async () => (await pixel(page, 120, 100))[0]).toBeLessThan(80)
  await page.getByRole('button', { name: 'Home' }).click(); await page.locator('.card').first().hover(); await page.getByRole('button', { name: 'Options for Backup' }).click(); const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Export project file' }).click()]); expect(d.suggestedFilename()).toBe('Backup.flipb'); await d.saveAs(`${OUT}/Backup.flipb`)
  await files(page, () => page.getByRole('button', { name: 'Import project' }).click(), [`${OUT}/Backup.flipb`]); await expect(page.locator('.card')).toHaveCount(2); await page.getByRole('button', { name: 'Open Backup 2' }).click(); await page.waitForSelector('.editor'); await expect.poll(async () => (await pixel(page, 120, 100))[0]).toBeLessThan(80)
  await page.getByRole('button', { name: 'Home' }).click(); await page.waitForSelector('.home'); writeFileSync(`${OUT}/bad.flipb`, 'not a project'); await files(page, () => page.getByRole('button', { name: 'Import project' }).click(), [`${OUT}/bad.flipb`]); await expect(page.locator('.toasts .error')).toContainText('damaged')
})

test('recording a voice adds a clip', async ({ page }) => {
  await create(page, { size: 'Sprite 256' }); await page.keyboard.press('w'); await page.locator('#add-track').click(); await page.getByRole('button', { name: 'Record voice' }).click(); await page.getByRole('button', { name: 'Start recording' }).click(); await page.waitForTimeout(1200); await page.getByRole('button', { name: 'Stop', exact: true }).click(); await page.getByRole('button', { name: 'Add to timeline' }).click(); await expect.poll(() => state(page, `E.comp().tracks.filter(t => t.kind === 'audio').length`)).toBe(1)
})

test('templates animate', async ({ page }) => {
  await page.goto('/?test'); await page.getByRole('button', { name: 'New project' }).first().click(); await page.getByLabel('Start from').selectOption('walk'); await page.getByRole('button', { name: 'Create project' }).click(); await page.getByRole('button', { name: 'Skip' }).click(); expect(await state(page, 'E.length()')).toBe(16); await page.keyboard.press('w'); await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/walk.png` })
  await page.getByRole('button', { name: 'Library', exact: true }).click(); await page.getByRole('radio', { name: 'Motion' }).click(); await page.getByRole('button', { name: /Character expressions/ }).click(); expect(await state(page, `E.selectedClip().clip.kind`)).toBe('group'); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/faces.png` })
})
