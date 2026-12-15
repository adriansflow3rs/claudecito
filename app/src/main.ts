// Claudecito: una ventana transparente del tamaño del escritorio, siempre encima. Los clics la atraviesan
// salvo cuando el mouse está sobre la mascota o sobre uno de sus globos.
import { powerMonitor, nativeTheme, shell, app, BrowserWindow, ipcMain, screen } from 'electron';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { EVENTS, EventTail } from './events';
import { fetchUsage, Usage } from './usage';
import { askClaude, chatPrompt, funPrompt, latestSession, planPrompt, Turn } from './claude';
import { watchWindows, Snapshot } from './windows';
import { askedToday, aboutLine, facts, load, musicTaste, parseJson, planTasks, today, update } from './data';

let win: BrowserWindow | null = null;

// La ventana cubre todos tus monitores (sin tapar sus barras de tareas); el dibujo sabe dónde está cada uno
let origin = { x: 0, y: 0, width: 0, height: 0 };
function areas() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().sort((a, b) => Number(b.id === primary) - Number(a.id === primary)).map((d) => d.workArea);
}
const localAreas = () => areas().map((a) => ({ x: a.x - origin.x, y: a.y - origin.y, w: a.width, h: a.height }));
function fitToScreen() {
  if (!win) return;
  const as = areas(), x = Math.min(...as.map((a) => a.x)), y = Math.min(...as.map((a) => a.y));
  origin = { x, y, width: Math.max(...as.map((a) => a.x + a.width)) - x, height: Math.max(...as.map((a) => a.y + a.height)) - y };
  win.setBounds(origin);
  win.webContents.send('displays', localAreas());
}
ipcMain.handle('displays', () => localAreas());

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
const setting = (k: string) => { const s = load().settings; return s && typeof s === 'object' ? (s as Record<string, string>)[k] : undefined; };
const lang = () => {                                     // el idioma que elegiste en Ajustes, o el de tu Windows
  const l = setting('lang');
  return l === 'Español' ? 'es' : l === 'English' ? 'en' : app.getLocale().startsWith('es') ? 'es' : 'en';
};
// Tema claro, oscuro o como Windows: Electron se lo pasa a los colores de los globos (prefers-color-scheme)
const applyTheme = () => { const t = load().theme; nativeTheme.themeSource = t === 'light' || t === 'dark' ? t : 'system'; };
ipcMain.handle('settings', () => { const d = load(); return { settings: d.settings || {}, theme: d.theme || 'auto' }; });
ipcMain.handle('set-setting', (_e, key: string, value: string) =>
  update((d) => { d.settings = { ...(d.settings as object), [key]: value }; }) && true);
ipcMain.handle('set-theme', (_e, mode: string) => { update((d) => { d.theme = mode; }); applyTheme(); return true; });
ipcMain.handle('data', () => {
  const d = load();
  return { tasks: d.tasks, day: d.day, name: d.profile?.name || '', facts: facts(d), known: Object.keys(d.profile || {}), music: musicTaste(d),
    coffee: d.profile?.coffee || '', evening: d.evening === today(), asked: askedToday(d) };
});
ipcMain.handle('learn', (_e, key: string, value: string) => update((d) => { d.profile = { ...d.profile, [key]: value.trim() }; }) && true);
ipcMain.handle('forget', () => update((d) => { d.profile = {}; d.music = []; d.seen = {}; }) && true);
ipcMain.handle('fun', (_e, evening = false) => askClaude(funPrompt(latestSession(), lang(), aboutLine(load(), today()), !!evening)));
ipcMain.handle('idle', () => powerMonitor.getSystemIdleTime());          // segundos sin tocar mouse ni teclado
ipcMain.handle('asked', (_e, key: string, answered: boolean) => update((d) => {   // las preguntas de hoy (máximo 3)
  const a = askedToday(d);
  a.n += 1; if (!answered) a.skip.push(key);
  d.asked = a;
}) && true);
ipcMain.handle('evening-done', () => update((d) => { d.evening = today(); }) && true);
ipcMain.on('music', (_e, taste: string) => {       // tu música en Spotify si lo tienes; si no, en YouTube
  shell.openExternal('spotify:search:' + encodeURIComponent(taste || 'lofi relax')).catch(() =>
    shell.openExternal('https://www.youtube.com/results?search_query=' + encodeURIComponent((taste || 'lofi') + ' relajante')));
});
ipcMain.handle('task-add', (_e, t: string) => update((d) => { if (t.trim() && !d.tasks.includes(t.trim())) d.tasks.push(t.trim()); }).tasks);
ipcMain.handle('task-done', (_e, t: string) => update((d) => { d.tasks = d.tasks.filter((x) => x !== t); }).tasks);
ipcMain.handle('plan', async (_e, plan: string) => {
  update((d) => { d.day = { date: today(), plan }; });
  if (!plan.trim()) return null;
  const ans = parseJson(await askClaude(planPrompt(plan, latestSession(), lang())));
  const tasks = planTasks(ans, plan);
  update((d) => { for (const t of tasks) if (!d.tasks.includes(t)) d.tasks.push(t); });
  return { message: typeof ans?.message === 'string' ? ans.message : '', tasks };
});
ipcMain.handle('chat', (_e, history: Turn[], q: string) =>
  askClaude(chatPrompt(history, q, latestSession(), lang(), aboutLine(load(), today()))));
ipcMain.on('focus-window', () => win?.focus());                          // para cerrar su menú cuando haces clic afuera

let usage: { at: number; data: Usage | null; pending?: Promise<Usage | null> } = { at: 0, data: null };
ipcMain.handle('usage', async (_e, fresh: boolean) => {
  if (!fresh && usage.data && Date.now() - usage.at < 5 * 60_000) return usage.data;   // no lo pide a cada rato
  usage.pending ??= fetchUsage(lang()).finally(() => (usage.pending = undefined));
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

// Se esconde si pones algo en pantalla completa (un juego, un video) y le cuenta al dibujo dónde están tus ventanas
let lastWins = '', hidden = false;
function onWindows(s: Snapshot) {
  if (!win) return;
  if (s.full !== hidden && !win.webContents.isLoading()) {
    hidden = s.full;
    if (hidden) win.hide(); else win.showInactive();
  }
  const wins = s.wins.map((w) => {
    const r = screen.screenToDipRect(null, w);
    return { id: w.id, x: r.x - origin.x, y: r.y - origin.y, w: r.width, h: r.height };
  }).filter((w) => w.x < origin.width && w.x + w.w > 0 && w.y < origin.height && w.y + w.h > 0);   // solo las de tus monitores
  const h = win.getNativeWindowHandle();
  const mine = s.fg === Number(h.length >= 8 ? h.readBigUInt64LE(0) : h.readUInt32LE(0));   // si la activa es Claudecito
  const msg = JSON.stringify({ fg: mine ? -1 : s.fg, wins });
  if (msg !== lastWins) { lastWins = msg; win.webContents.send('windows', JSON.parse(msg)); }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();                                                             // ya hay un Claudecito abierto
} else {
  app.whenReady().then(() => {
    applyTheme();
    createWindow();
    for (const ev of ['display-metrics-changed', 'display-added', 'display-removed'] as const) screen.on(ev as 'display-added', fitToScreen);
    const tail = new EventTail(process.env.CLAUDECITO_EVENTS || EVENTS, (ev) => win?.webContents.send('claude-event', ev));
    tail.start();
    const watcher = watchWindows(onWindows);
    app.on('will-quit', () => watcher.kill());
  });
  app.on('window-all-closed', () => app.quit());
}
