import { contextBridge, ipcRenderer } from 'electron';

// Lo único que la ventana de Claudecito puede pedirle a la app
contextBridge.exposeInMainWorld('claudecito', {
  onEvent: (cb: (ev: unknown) => void) => ipcRenderer.on('claude-event', (_e, ev) => cb(ev)),
  setClickThrough: (on: boolean) => ipcRenderer.send('click-through', on),
  quit: () => ipcRenderer.send('quit'),
  focusWindow: () => ipcRenderer.send('focus-window'),
  usage: (fresh = false) => ipcRenderer.invoke('usage', fresh),
  session: () => ipcRenderer.invoke('session'),
  chat: (history: unknown, q: string) => ipcRenderer.invoke('chat', history, q),
  focusClaude: () => ipcRenderer.send('focus-claude'),
});
