import { Page, expect, test as base } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

export const OUT = 'e2e/out'
mkdirSync(OUT, { recursive: true })
/** Every test fails if the page logged an error it didn't expect. */
export const test = base.extend<{ errors: string[] }>({
  errors: [async ({ page }, use) => { const e: string[] = []; page.on('pageerror', x => e.push(String(x.stack ?? x))); page.on('console', m => { if (m.type() === 'error') e.push(m.text()) }); await use(e); expect(e, 'errors in the page').toEqual([]) }, { auto: true }],
})
export { expect }
export async function create(page: Page, o: { size?: string; fps?: number; name?: string } = {}) {
  await page.goto('/?test'); await page.waitForSelector('.home')
  await page.getByRole('button', { name: 'New project' }).first().click()
  if (o.name) await page.getByLabel('Name').fill(o.name)
  if (o.size) await page.locator('.presets button', { hasText: new RegExp('^' + o.size + '\\d') }).click()
  if (o.fps) await page.locator('.chips').getByText(String(o.fps), { exact: true }).click()
  await page.getByRole('button', { name: 'Create project' }).click()
  await page.getByRole('button', { name: 'Skip' }).click()
  await page.waitForFunction(() => (window as any).flip.get().screen === 'editor' && !(window as any).flip.get().tour)
}
/** Draws through points given in project coordinates. */
export async function draw(page: Page, pts: [number, number][], steps = 6) {
  const at = await screen(page)
  const [a, ...rest] = pts.map(at)
  await page.mouse.move(a.x, a.y); await page.mouse.down()
  for (const p of rest) await page.mouse.move(p.x, p.y, { steps })
  await page.mouse.up(); await settle(page)
}
export async function click(page: Page, x: number, y: number, o: any = {}) { const p = (await screen(page))([x, y]); await page.mouse.click(p.x, p.y, o); await settle(page) }
export async function screen(page: Page) {
  const b = (await page.locator('#stage').boundingBox())!, v = await page.evaluate(() => (window as any).flip.get().view)
  return ([x, y]: [number, number]) => ({ x: b.x + v.x + x * v.z, y: b.y + v.y + y * v.z })
}
export const settle = (page: Page) => page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
/** Colour of the finished picture at a point, exactly as it would be exported. */
export const pixel = (page: Page, x: number, y: number, f?: number) => page.evaluate(async ([x, y, f]) => {
  const { E, get } = (window as any).flip, p = E.project(), b = await E.frames.get(p, p.comps[p.rootId], f ?? get().frame, p.width, p.height), c = new OffscreenCanvas(1, 1), g = c.getContext('2d')!
  g.drawImage(b, -x!, -y!); return [...g.getImageData(0, 0, 1, 1).data]
}, [x, y, f ?? null] as const)
export const state = <T>(page: Page, f: string) => page.evaluate(`(() => { const { E, get } = window.flip; return ${f} })()`) as Promise<T>
export async function exportFile(page: Page, name: string): Promise<string> {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 100_000 }), page.locator('.modal-foot .primary').click()])
  const path = `${OUT}/${name}`; await d.saveAs(path); return path
}
export const probe = (file: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file]).toString())
/** A tone that beeps once a second, as a WAV file. */
export function wav(seconds: number, rate = 44100): string {
  const n = seconds * rate, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE((i % rate) < rate * 0.1 ? Math.sin(i / rate * 880 * 6.283) * 20000 : 0, 44 + i * 2)
  const f = `${OUT}/beeps.wav`; writeFileSync(f, b); return f
}
export async function files(page: Page, trigger: () => Promise<void>, list: string[]) { const [c] = await Promise.all([page.waitForEvent('filechooser'), trigger()]); await c.setFiles(list); await page.waitForFunction(() => !(window as any).flip.get().busy); await settle(page) }
