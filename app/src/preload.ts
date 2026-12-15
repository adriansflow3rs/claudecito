import { contextBridge, ipcRenderer } from 'electron';

// Lo único que la ventana de Claudecito puede pedirle a la app
contextBridge.exposeInMainWorld('claudecito', {
  onEvent: (cb: (ev: unknown) => void) => ipcRenderer.on('claude-event', (_e, ev) => cb(ev)),
  onWindows: (cb: (w: unknown) => void) => ipcRenderer.on('windows', (_e, w) => cb(w)),
  displays: () => ipcRenderer.invoke('displays'),
  onDisplays: (cb: (a: unknown) => void) => ipcRenderer.on('displays', (_e, a) => cb(a)),
  setClickThrough: (on: boolean) => ipcRenderer.send('click-through', on),
  quit: () => ipcRenderer.send('quit'),
  focusWindow: () => ipcRenderer.send('focus-window'),
  usage: (fresh = false) => ipcRenderer.invoke('usage', fresh),
  session: () => ipcRenderer.invoke('session'),
  data: () => ipcRenderer.invoke('data'),
  addTask: (t: string) => ipcRenderer.invoke('task-add', t),
  doneTask: (t: string) => ipcRenderer.invoke('task-done', t),
  plan: (p: string) => ipcRenderer.invoke('plan', p),
  learn: (key: string, value: string) => ipcRenderer.invoke('learn', key, value),
  forget: () => ipcRenderer.invoke('forget'),
  fun: () => ipcRenderer.invoke('fun'),
  music: (taste: string) => ipcRenderer.send('music', taste),
  chat: (history: unknown, q: string) => ipcRenderer.invoke('chat', history, q),
  settings: () => ipcRenderer.invoke('settings'),
  setSetting: (k: string, v: string) => ipcRenderer.invoke('set-setting', k, v),
  setTheme: (m: string) => ipcRenderer.invoke('set-theme', m),
  focusClaude: () => ipcRenderer.send('focus-claude'),
});
