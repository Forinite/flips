/** Differences between the desktop app, the mobile apps and a plain browser live here and nowhere else. */
import { Capacitor, registerPlugin } from '@capacitor/core'

export interface DesktopBridge {
  platform: string
  saveFile(name: string, data: ArrayBuffer): Promise<string | null>
  speak(text: string, voice: string, rate: number, pitch: number): Promise<ArrayBuffer>
  voices(): Promise<{ id: string; name: string }[]>
  onOpenFile(f: (name: string, data: ArrayBuffer) => void): void
  onCloseRequest(f: () => Promise<boolean>): void
  setTitle(t: string): void
}
declare global { interface Window { desktop?: DesktopBridge } }
interface SpeechPlugin {
  voices(): Promise<{ voices: { id: string; name: string }[] }>
  synthesize(o: { text: string; voice: string; rate: number; pitch: number }): Promise<{ data: string }>
}
const Speech = registerPlugin<SpeechPlugin>('SpeechFile')

export const desktop = typeof window !== 'undefined' ? window.desktop : undefined
export const native = Capacitor.isNativePlatform()
export const platformName = desktop ? 'desktop' : native ? Capacitor.getPlatform() : 'web'
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

export const safeName = (s: string) => s.replace(/[^\p{L}\p{N}._ -]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled'

const toBase64 = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok((r.result as string).split(',')[1] ?? ''); r.onerror = () => no(r.error); r.readAsDataURL(b) })

/** Hands a finished file to the user. Returns false when they cancelled. */
export async function saveFile(blob: Blob, name: string): Promise<boolean> {
  if (desktop) return (await desktop.saveFile(name, await blob.arrayBuffer())) !== null
  if (native) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem'), { Share } = await import('@capacitor/share')
    const path = `exports/${name}`, CHUNK = 3 * 512 * 1024 // whole base64 groups, so pieces can be appended
    await Filesystem.writeFile({ path, directory: Directory.Cache, data: await toBase64(blob.slice(0, CHUNK)), recursive: true })
    for (let i = CHUNK; i < blob.size; i += CHUNK) await Filesystem.appendFile({ path, directory: Directory.Cache, data: await toBase64(blob.slice(i, i + CHUNK)) })
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache })
    try { await Share.share({ title: name, url: uri, dialogTitle: `Save or share ${name}` }) } catch (e) { if (/cancel/i.test(String(e))) return false; throw e }
    return true
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  return true
}

export const canSpeak = () => !!desktop || platformName === 'android'
export async function voices(): Promise<{ id: string; name: string }[]> {
  if (desktop) return desktop.voices()
  if (platformName === 'android') return (await Speech.voices()).voices
  return []
}
export async function speak(text: string, voice: string, rate: number, pitch: number): Promise<Blob> {
  if (desktop) return new Blob([await desktop.speak(text, voice, rate, pitch)], { type: 'audio/wav' })
  const { data } = await Speech.synthesize({ text, voice, rate, pitch })
  return new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: 'audio/wav' })
}
export function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise(ok => {
    const i = document.createElement('input')
    i.type = 'file'; i.accept = accept; i.multiple = multiple; i.style.display = 'none'
    document.body.append(i)
    i.onchange = () => { ok([...(i.files ?? [])]); i.remove() }
    ;(i as any).oncancel = () => { ok([]); i.remove() }
    i.click()
  })
}
