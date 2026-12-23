const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  saveFile: (name, data) => ipcRenderer.invoke('save-file', name, data),
  speak: (text, voice, rate, pitch) => ipcRenderer.invoke('speak', text, voice, rate, pitch),
  voices: () => ipcRenderer.invoke('voices'),
  onOpenFile: f => { ipcRenderer.on('open-file', (_e, m) => f(m.name, m.data)); ipcRenderer.send('ready') },
  onCloseRequest: f => ipcRenderer.on('close-request', async () => { let ok = false; try { ok = await f() } catch { ok = false } ipcRenderer.send('close-answer', ok) }),
  setTitle: t => ipcRenderer.send('title', t),
})
