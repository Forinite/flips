import { devices } from '@playwright/test'
import { OUT, expect, pixel, screen, settle, state, test } from './helpers'
const { defaultBrowserType: _, ...phone } = devices['Pixel 7']
test.use({ ...phone })

test('phone: draw with a finger, pinch without drawing, two-finger undo, panels open', async ({ page }) => {
  await page.goto('/?test'); await page.waitForSelector('.home'); await page.screenshot({ path: `${OUT}/phone-home.png` })
  await page.getByRole('button', { name: 'New project' }).first().tap(); await page.screenshot({ path: `${OUT}/phone-new.png` }); await page.getByRole('button', { name: 'Create project' }).tap(); await page.screenshot({ path: `${OUT}/phone-tour.png` }); await page.getByRole('button', { name: 'Skip' }).tap(); await settle(page)
  const cdp = await page.context().newCDPSession(page), send = (type: string, pts: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: pts.map((p, id) => ({ ...p, id })) }), at = await screen(page)
  const a = at([400, 500]), b = at([1500, 500])
  await send('touchStart', [a]); for (let i = 1; i <= 12; i++) await send('touchMove', [{ x: a.x + (b.x - a.x) * i / 12, y: a.y }]); await send('touchEnd', []); await settle(page)
  expect((await pixel(page, 900, 500))[0]).toBeLessThan(60); expect(await state(page, 'E.history.past.length')).toBe(1); await page.screenshot({ path: `${OUT}/phone-draw.png` })
  const z = await state<number>(page, 'get().view.z'), c = at([900, 700]) // second finger lands after the first: no mark may be left
  await send('touchStart', [{ x: c.x - 40, y: c.y }]); await send('touchMove', [{ x: c.x - 41, y: c.y }]); await send('touchStart', [{ x: c.x - 40, y: c.y }, { x: c.x + 40, y: c.y }]); for (let i = 1; i <= 8; i++) await send('touchMove', [{ x: c.x - 40 - i * 7, y: c.y }, { x: c.x + 40 + i * 7, y: c.y }]); await send('touchEnd', []); await settle(page)
  expect(await state<number>(page, 'get().view.z')).toBeGreaterThan(z * 1.5); expect(await state(page, 'E.history.past.length')).toBe(1)
  await send('touchStart', [{ x: c.x - 40, y: c.y }, { x: c.x + 40, y: c.y }]); await send('touchEnd', []); await expect.poll(() => state(page, 'E.history.past.length')).toBe(0)
  await page.getByRole('button', { name: 'Properties' }).tap(); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/phone-panel.png` }); await page.locator('.drawer-veil').tap({ position: { x: 20, y: 300 } })
  await page.getByRole('radio', { name: 'Studio' }).tap(); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/phone-studio.png` })
})
