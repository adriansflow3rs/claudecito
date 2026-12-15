import { contextBridge, ipcRenderer } from 'electron';

// Lo único que la ventana de Claudecito puede pedirle a la app
contextBridge.exposeInMainWorld('claudecito', {
  onEvent: (cb: (ev: unknown) => void) => ipcRenderer.on('claude-event', (_e, ev) => cb(ev)),
  setClickThrough: (on: boolean) => ipcRenderer.send('click-through', on),
  menu: () => ipcRenderer.send('menu'),
  focusClaude: () => ipcRenderer.send('focus-claude'),
});
