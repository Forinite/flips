// Desktop shell: one window, files, and the computer's own speech voices. All animation code runs in the page.
const { app, BrowserWindow, dialog, ipcMain, shell, session, protocol, net, Menu } = require('electron')
const { execFile } = require('node:child_process')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { pathToFileURL } = require('node:url')

const DIST = path.join(__dirname, '..', 'dist')
let win = null, closing = false, waiting = []
app.setName('FlipBClip')
if (!app.requestSingleInstanceLock()) app.quit()
// A real origin (rather than file://) gives the page stable storage, module workers and WebAssembly streaming.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }])

function openFile(file) {
  if (!file || !file.toLowerCase().endsWith('.flipb')) return
  try { const m = { name: path.basename(file), data: fs.readFileSync(file) }; if (win && !win.webContents.isLoading()) win.webContents.send('open-file', m); else waiting.push(m) } catch (e) { console.error(e) }
}
app.on('open-file', (e, f) => { e.preventDefault(); openFile(f) })
app.on('second-instance', (_e, argv) => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } argv.slice(1).forEach(openFile) })

function create() {
  win = new BrowserWindow({ width: 1440, height: 900, minWidth: 720, minHeight: 520, backgroundColor: '#17181b', show: false, autoHideMenuBar: true, title: 'FlipBClip', icon: path.join(DIST, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false } })
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://flipbclip/')) e.preventDefault() })
  win.on('close', e => { if (closing) return; e.preventDefault(); win.webContents.send('close-request') })
  win.webContents.on('render-process-gone', async () => { const r = await dialog.showMessageBox({ type: 'error', message: 'FlipBClip stopped unexpectedly.', detail: 'Your work was saved automatically. Reopen to continue from the last save.', buttons: ['Reopen', 'Quit'] }); if (r.response === 0) win.reload(); else { closing = true; app.quit() } })
  win.loadURL('app://flipbclip/index.html' + (process.env.FLIPB_TEST ? '?test' : ''))
}
ipcMain.on('ready', e => { waiting.splice(0).forEach(m => e.sender.send('open-file', m)) })
ipcMain.on('close-answer', async (_e, ok) => {
  if (!ok) { const r = await dialog.showMessageBox(win, { type: 'warning', message: 'The last changes could not be saved.', detail: 'If you close now, they will be lost.', buttons: ['Keep working', 'Close anyway'], defaultId: 0, cancelId: 0 }); if (r.response === 0) return }
  closing = true; win.close()
})
ipcMain.on('title', (_e, t) => win && win.setTitle(String(t)))
ipcMain.handle('save-file', async (_e, name, data) => {
  const ext = path.extname(name).slice(1), dir = app.getPath(/mp4|webm|gif/.test(ext) ? 'videos' : 'documents')
  const file = process.env.FLIPB_SAVE_DIR ? path.join(process.env.FLIPB_SAVE_DIR, name) : (await dialog.showSaveDialog(win, { defaultPath: path.join(dir, name), filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : [] })).filePath
  if (!file) return null
  await fs.promises.writeFile(file, Buffer.from(data)); return file
})

/* ---------- speech: uses whatever the operating system provides ---------- */
const run = (cmd, args, input) => new Promise((ok, no) => { const c = execFile(cmd, args, { maxBuffer: 1 << 26, windowsHide: true }, (e, out) => (e ? no(e) : ok(out))); if (input !== undefined) { c.stdin.on('error', () => {}); c.stdin.end(input) } })
const ps = (script, env) => new Promise((ok, no) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { env: { ...process.env, ...env }, windowsHide: true }, (e, out) => (e ? no(e) : ok(out))))
ipcMain.handle('voices', async () => {
  if (process.platform === 'win32') return (await ps('Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | Where-Object Enabled | ForEach-Object { $_.VoiceInfo.Name + "|" + $_.VoiceInfo.Culture }')).split(/\r?\n/).filter(Boolean).map(l => { const [n, c] = l.split('|'); return { id: n, name: `${n} (${c})` } })
  if (process.platform === 'darwin') return (await run('say', ['-v', '?'])).split('\n').map(l => l.match(/^(.+?)\s{2,}([a-z]{2}[_-]\w+)/)).filter(Boolean).map(m => ({ id: m[1], name: `${m[1]} (${m[2].replace('_', '-')})` }))
  return (await run('espeak-ng', ['--voices'])).split('\n').slice(1).map(l => l.trim().split(/\s+/)).filter(p => p.length > 3).map(p => ({ id: p[1], name: `${p[3].replace(/_/g, ' ')} (${p[1]})` })).sort((a, b) => Number(b.id.startsWith('en')) - Number(a.id.startsWith('en')))
})
ipcMain.handle('speak', async (_e, text, voice, rate, pitch) => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'flipb-')), out = path.join(dir, 'voice.wav')
  try {
    text = String(text).slice(0, 4000); rate = Math.min(2, Math.max(0.5, +rate || 1)); pitch = Math.min(2, Math.max(0.5, +pitch || 1))
    if (process.platform === 'win32') {
      // Text travels through the environment and SSML escaping, never through the command itself.
      const x = s => s.replace(/[<>&"']/g, c => `&#${c.charCodeAt(0)};`), pc = n => `${n >= 1 ? '+' : ''}${Math.round((n - 1) * 100)}%`
      await ps('Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; if ($env:FB_VOICE) { $s.SelectVoice($env:FB_VOICE) }; $s.SetOutputToWaveFile($env:FB_OUT); $s.SpeakSsml("<speak version=`"1.0`" xmlns=`"http://www.w3.org/2001/10/synthesis`" xml:lang=`"" + $s.Voice.Culture + "`">" + $env:FB_TEXT + "</speak>"); $s.Dispose()', { FB_VOICE: String(voice || ''), FB_OUT: out, FB_TEXT: `<prosody rate="${pc(rate)}" pitch="${pc(pitch)}">${x(text)}</prosody>` })
    } else if (process.platform === 'darwin') await run('say', [...(voice ? ['-v', String(voice)] : []), '-r', String(Math.round(175 * rate)), '--data-format=LEI16@44100', '-o', out, '-f', '-'], `[[pbas ${Math.round(46 * pitch)}]] ${text}`)
    else await run('espeak-ng', [...(voice ? ['-v', String(voice)] : []), '-s', String(Math.round(165 * rate)), '-p', String(Math.min(99, Math.round(50 * pitch))), '-w', out, '--stdin'], text)
    const b = await fs.promises.readFile(out); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
  } finally { await fs.promises.rm(dir, { recursive: true, force: true }) }
})

app.whenReady().then(() => {
  protocol.handle('app', req => { const p = path.normalize(path.join(DIST, decodeURIComponent(new URL(req.url).pathname))); if (p !== DIST && !p.startsWith(DIST + path.sep)) return new Response('Not found', { status: 404 }); return net.fetch(pathToFileURL(p).toString()).catch(() => new Response('Not found', { status: 404 })) })
  const allow = ['media', 'clipboard-read', 'clipboard-sanitized-write', 'persistent-storage']
  session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(allow.includes(p))); session.defaultSession.setPermissionCheckHandler((_w, p) => allow.includes(p))
  // The page handles its own shortcuts; macOS still needs an Edit menu for text fields.
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { label: 'Edit', submenu: [{ role: 'cut', registerAccelerator: false }, { role: 'copy', registerAccelerator: false }, { role: 'paste', registerAccelerator: false }] }, { role: 'windowMenu' }]) : null)
  create(); process.argv.slice(1).forEach(openFile)
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) { closing = false; create() } })
})
app.on('window-all-closed', () => app.quit())
