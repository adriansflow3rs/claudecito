// Claudecito: una ventana transparente del tamaño del escritorio, siempre encima. Los clics la atraviesan
// salvo cuando el mouse está sobre la mascota o sobre uno de sus globos.
import { app, BrowserWindow, ipcMain, screen } from 'electron';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { EVENTS, EventTail } from './events';
import { fetchUsage, Usage } from './usage';
import { askClaude, chatPrompt, latestSession, Turn } from './claude';

let win: BrowserWindow | null = null;

function fitToScreen() {
  if (!win) return;
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;   // sin tapar la barra de tareas
  win.setBounds({ x, y, width, height });
}

function createWindow() {
  win = new BrowserWindow({
    transparent: true, frame: false, resizable: false, movable: false, hasShadow: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, title: 'Claudecito',
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setIgnoreMouseEvents(true, { forward: true });                       // empieza dejando pasar los clics
  fitToScreen();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win?.showInactive());                   // aparece sin robarte el foco
  const debug = process.env.CLAUDECITO_DEBUG;                              // archivo donde anotar lo que pasa, para probar
  if (debug) win.webContents.on('console-message', (e) => fs.appendFileSync(debug, e.message + '\n'));
  win.on('closed', () => (win = null));
}

ipcMain.on('click-through', (_e, on: boolean) => win?.setIgnoreMouseEvents(on, { forward: true }));

ipcMain.on('quit', () => app.quit());
ipcMain.handle('session', () => latestSession());
ipcMain.handle('chat', (_e, history: Turn[], q: string) =>
  askClaude(chatPrompt(history, q, latestSession(), app.getLocale().startsWith('es') ? 'es' : 'en')));
ipcMain.on('focus-window', () => win?.focus());                          // para cerrar su menú cuando haces clic afuera

let usage: { at: number; data: Usage | null; pending?: Promise<Usage | null> } = { at: 0, data: null };
ipcMain.handle('usage', async (_e, fresh: boolean) => {
  if (!fresh && usage.data && Date.now() - usage.at < 5 * 60_000) return usage.data;   // no lo pide a cada rato
  usage.pending ??= fetchUsage(app.getLocale().startsWith('es') ? 'es' : 'en').finally(() => (usage.pending = undefined));
  const data = await usage.pending;
  if (data) usage = { at: Date.now(), data };
  return data ?? usage.data;
});

ipcMain.on('focus-claude', () => {
  // La primera ventana con "Claude" en el título que no sea Claudecito: la terminal o la app de Claude
  const ps = "$p = Get-Process | Where-Object { $_.MainWindowTitle -match 'claude' -and $_.MainWindowTitle -notmatch 'claudecito' } | " +
    "Select-Object -First 1; if ($p) { (New-Object -ComObject WScript.Shell).AppActivate($p.Id) | Out-Null }";
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true }, () => {});
});

if (!app.requestSingleInstanceLock()) {
  app.quit();                                                             // ya hay un Claudecito abierto
} else {
  app.whenReady().then(() => {
    createWindow();
    screen.on('display-metrics-changed', fitToScreen);
    const tail = new EventTail(process.env.CLAUDECITO_EVENTS || EVENTS, (ev) => win?.webContents.send('claude-event', ev));
    tail.start();
  });
  app.on('window-all-closed', () => app.quit());
}
