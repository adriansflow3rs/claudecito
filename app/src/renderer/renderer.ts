// La mascota: lógica a 20 pasos por segundo (como la versión en Python) y dibujo a 60 cuadros, suavizado entre pasos.
import { petRows, PAL, S, COLS } from './sprite.js';
import { T, askWords, doingWords } from './words.js';
import { SPARK, el, header, menu, usageView, setKind, Usage, MenuItem } from './panels.js';

interface ClaudeEvent { e: string; tool?: string; what?: string; detail?: string; cwd?: string; t: number }
declare global {
  interface Window {
    claudecito: {
      onEvent(cb: (ev: ClaudeEvent) => void): void;
      setClickThrough(on: boolean): void;
      quit(): void;
      focusWindow(): void;
      usage(fresh?: boolean): Promise<Usage | null>;
      session(): Promise<{ first: string; last: string; cwd: string } | null>;
      chat(history: [string, string][], q: string): Promise<string | null>;
      data(): Promise<{ tasks: string[]; day?: { date: string; plan: string }; name: string; facts: [string, string][]; known: string[]; music: string }>;
      learn(key: string, value: string): Promise<boolean>;
      forget(): Promise<boolean>;
      fun(): Promise<string | null>;
      music(taste: string): void;
      addTask(t: string): Promise<string[]>;
      doneTask(t: string): Promise<string[]>;
      plan(p: string): Promise<{ message: string; tasks: string[] } | null>;
      focusClaude(): void;
    };
  }
}
const api = window.claudecito;

const TICK = 50, GRAVITY = 1.3, WALK = 2.5;
const W = COLS * S, H = 14 * S;                       // el canvas: 18 x 14 pixeles de mascota
const canvas = document.getElementById('pet') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const tagEl = document.getElementById('tag')!;
const bubbleEl = document.getElementById('bubble')!;
const bubbleText = bubbleEl.querySelector('.text')!;
const permEl = document.getElementById('perm')!;
const panelEl = document.getElementById('panel')!;

// ---------- estado ----------
export const pet = {
  x: 200, y: 0, vx: 0, vy: 0, px: 200, py: 0,        // x, y = esquina de arriba del canvas; px, py = paso anterior
  dir: 1, state: 'idle', until: 60, t: 0, t0: 0,
  dragging: false, blinkUntil: 0, squashUntil: 0, waveUntil: 0,
  busy: false, doing: '', doingAt: 0,
};
const floorY = () => window.innerHeight - H + S;      // la fila de sombra queda bajo sus pies
const onGround = () => pet.y >= floorY() - 0.5;

function start(state: string, ticks: number) {
  pet.state = state; pet.until = pet.t + ticks; pet.t0 = pet.t;
  if (state === 'jump' && onGround()) pet.vy = -13;
}

const WEIGHTS: Record<string, number> = { idle: 2, walk: 3, sit: 1, look: 0.8, wave: 0.4, jump: 0.3, spin: 0.3, nod: 0.3, shy: 0.2 };
function think() {
  if (quiet()) { start('sit', 200); return; }                  // no molestar: sentadito y quieto
  if (Date.now() < meditateUntil) { start('meditate', 200); return; }
  if (focusEnd) { start(Math.random() < 0.7 ? 'idle' : 'sit', 100); return; }   // en enfoque no se pasea
  if (panelEl.classList.contains('on') || permEl.classList.contains('on')) { start('idle', 40); return; }   // te espera quieto
  let r = Math.random() * Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  const pick = Object.keys(WEIGHTS).find((k) => (r -= WEIGHTS[k]) < 0) || 'idle';
  if (pick === 'walk') pet.dir = Math.random() < 0.5 ? -1 : 1;
  const ticks: Record<string, number> = { idle: 60 + rand(80), walk: 40 + rand(70), sit: 100 + rand(120), look: 60 };
  start(pick, ticks[pick] ?? 30 + rand(10));
}
const rand = (n: number) => Math.floor(Math.random() * n);

// ---------- un paso de lógica ----------
function step() {
  pet.px = pet.x; pet.py = pet.y; pet.t++;
  if (pet.t > pet.blinkUntil + 60 && Math.random() < 0.02) pet.blinkUntil = pet.t + 3;
  if (pet.dragging) return;
  if (pet.t >= pet.until) think();

  const floor = floorY();
  if (!onGround() || pet.vy < 0) {                    // en el aire: cae
    pet.vy += GRAVITY;
    pet.y = Math.min(floor, pet.y + pet.vy);
    pet.x += pet.vx;
    if (pet.y >= floor) {                             // aterriza
      if (pet.vy > 8) pet.squashUntil = pet.t + 3;
      pet.vy = 0; pet.vx = 0;
    }
  } else if (pet.state === 'walk') {
    pet.x += pet.dir * WALK;
  }
  const maxX = window.innerWidth - W;
  if (pet.x < 0 || pet.x > maxX) {                    // rebota en el borde de la pantalla
    pet.x = Math.max(0, Math.min(maxX, pet.x));
    pet.dir = pet.x <= 0 ? 1 : -1; pet.vx = -pet.vx * 0.5;
  }
}

// ---------- dibujo ----------
function draw(alpha: number) {
  const x = pet.px + (pet.x - pet.px) * alpha, y = pet.py + (pet.y - pet.py) * alpha;
  canvas.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  const ground = onGround() && !pet.dragging;
  const moving = pet.state === 'walk' && ground;
  const rows = petRows({
    state: pet.state, t: pet.t, dir: pet.dir, dragging: pet.dragging, falling: pet.vy > 3 && !pet.dragging,
    blink: pet.t < pet.blinkUntil, moving, squash: pet.t < pet.squashUntil,
    waving: pet.t < pet.waveUntil, look: lookDir(x),
  });
  const t = pet.t;
  let bob = 0;
  if (moving) bob = (t >> 1) % 2 ? 3 : 0;
  else if (pet.state === 'nod' && ground) bob = Math.floor(t / 4) % 2 ? 4 : 0;
  else if (ground) bob = Math.floor(t / 18) % 2 ? 2 : 0;   // respira
  ctx.clearRect(0, 0, W, H);
  const top = (13 - rows.length) * S - bob;
  if (ground) {                                       // sombrita
    ctx.fillStyle = 'rgba(0,0,0,.16)';
    ctx.beginPath(); ctx.ellipse(W / 2, 13 * S + 1, 7 * S, S * 0.8, 0, 0, Math.PI * 2); ctx.fill();
  }
  rows.forEach((row, ry) => [...row].forEach((ch, rx) => {
    if (ch === '.') return;
    ctx.fillStyle = PAL[ch]; ctx.fillRect(rx * S, top + ry * S, S, S);
  }));
  if (pet.state === 'jump' || (pet.state === 'happy' && t % 20 < 10)) sparkle(t);
  if (focusEnd) {                                     // barrita del enfoque sobre su cabeza
    const left = Math.max(0, (focusEnd - Date.now()) / FOCUS);
    ctx.fillStyle = '#f3d9cc'; ctx.fillRect(4 * S, top - 6, 10 * S, 3);
    ctx.fillStyle = '#e5534b'; ctx.fillRect(4 * S, top - 6, 10 * S * left, 3);
  }
  if (pet.state === 'meditate') {                     // aura tranquila que respira
    ctx.fillStyle = `rgba(217,119,87,${0.12 + 0.1 * Math.sin(t / 10)})`;
    ctx.beginPath(); ctx.ellipse(W / 2, top + 5 * S, 8.5 * S, 5 * S, 0, 0, Math.PI * 2); ctx.fill();
  }
  placeOverlays(x, y);
}

let mouseX = -1, mouseY = -1;
function lookDir(x: number) {
  if (pet.state === 'idle' && mouseX >= 0) {
    const dx = mouseX - (x + W / 2);
    return dx < -40 ? -1 : dx > 40 ? 1 : 0;
  }
  if (pet.state === 'look') return [-1, 0, 1, 0][Math.floor(pet.t / 15) % 4];
  if (pet.state === 'spin') return [-1, 1][Math.floor(pet.t / 4) % 2];
  if (pet.state === 'walk') return pet.dir;
  return 0;
}

function sparkle(t: number) {                         // brillitos de alegría
  ctx.fillStyle = '#f2c94c';
  const k = t % 8 < 4;
  ctx.fillRect(k ? 1 * S : 0, k ? 1 * S : 2 * S, S, S);
  ctx.fillRect(k ? 16 * S : 17 * S, k ? 2 * S : 0, S, S);
}

// ---------- globos sobre su cabeza ----------
const GAP = 10;
function placeOverlays(x: number, y: number) {
  const cx = x + W / 2, headY = y + 4 * S;
  let above = headY - GAP;
  for (const el of [panelEl, permEl, bubbleEl, tagEl]) {
    if (!el.classList.contains('on')) continue;
    const w = el.offsetWidth, h = el.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, cx - w / 2));
    const top = Math.max(8, above - h);
    el.style.left = `${left}px`; el.style.top = `${top}px`;
    el.style.setProperty('--tail', `${Math.max(16, Math.min(w - 16, cx - left))}px`);
    above = top - 8;
  }
}

let bubbleTimer = 0, typeTimer = 0, queued: [string, number] | null = null;
export function say(text: string, secs = 4) {
  text = T(text);
  if (quiet()) return;
  if (permEl.classList.contains('on') || panelEl.classList.contains('on')) { queued = [text, secs]; return; }   // no tapa nada abierto
  clearTimeout(bubbleTimer); clearInterval(typeTimer);
  tagEl.classList.remove('on');
  bubbleText.textContent = '';
  bubbleEl.classList.add('on');
  let i = 0;
  typeTimer = window.setInterval(() => {               // se escribe letra a letra
    bubbleText.textContent = text.slice(0, ++i);
    if (i >= text.length) clearInterval(typeTimer);
  }, 16);
  bubbleTimer = window.setTimeout(() => { bubbleEl.classList.remove('on'); updateTag(); }, secs * 1000 + text.length * 16);
}

function updateTag() {
  const show = pet.busy && pet.doing && Date.now() - pet.doingAt < 120_000 &&
    !bubbleEl.classList.contains('on') && !permEl.classList.contains('on') && !panelEl.classList.contains('on');
  if (show) tagEl.innerHTML = `${SPARK}<span></span>`, (tagEl.querySelector('span')!.textContent = T(doingWords(pet.doing)));
  tagEl.classList.toggle('on', !!show);
}


function permission(ev: ClaudeEvent) {
  closePanel(false);
  clearTimeout(bubbleTimer); clearInterval(typeTimer);
  bubbleEl.classList.remove('on'); tagEl.classList.remove('on');
  const where = project(ev.cwd);
  permEl.innerHTML = `<header>${SPARK}<span class="title"></span></header><div class="where"></div>
    <p class="ask"></p>${ev.detail ? '<pre></pre>' : ''}<div class="hint"></div>
    <div class="row"><button class="close"></button><button class="primary go"></button></div>`;
  permEl.querySelector('.title')!.textContent = T('Claude te pide permiso');
  permEl.querySelector('.where')!.textContent = where;
  permEl.querySelector('.ask')!.textContent = T('Quiere ' + askWords(ev));
  if (ev.detail) permEl.querySelector('pre')!.textContent = ev.detail.slice(0, 400);
  permEl.querySelector('.hint')!.textContent = T('Apruébalo o recházalo en Claude Code.');
  permEl.querySelector('.close')!.textContent = T('Cerrar');
  permEl.querySelector('.go')!.textContent = T('Ir a Claude Code');
  permEl.querySelector('.close')!.addEventListener('click', closePerm);
  permEl.querySelector('.go')!.addEventListener('click', () => { closePerm(); api.focusClaude(); });
  permEl.classList.add('on');
  permAt = Date.now();
  pet.waveUntil = pet.t + 40; start('idle', 200);
}
let permAt = 0;
function closePerm() {
  permEl.classList.remove('on');
  setHit(false);
  flushQueued();
}
function flushQueued() {
  if (queued) { const [t, s] = queued; queued = null; setTimeout(() => say(t, s), 300); } else updateTag();
}

const project = (cwd?: string) => (cwd || '').split(/[\\/]/).filter(Boolean).pop() || '';

// ---------- avisos de Claude Code ----------
api.onEvent((ev) => {
  const after = Date.now() - permAt > 1500;
  if (permEl.classList.contains('on') && after && ['tool', 'done', 'busy'].includes(ev.e)) closePerm();   // ya respondiste
  switch (ev.e) {
    case 'busy': pet.busy = true; pet.doing = ''; break;
    case 'tool': pet.busy = true; pet.doing = ev.what || ''; pet.doingAt = Date.now(); break;
    case 'perm': permission(ev); break;
    case 'need': if (!permEl.classList.contains('on')) { pet.waveUntil = pet.t + 40; say('Claude te necesita 👋\n' + project(ev.cwd), 5); } break;
    case 'done': pet.busy = false; start('jump', 24); say('¡Claude terminó! ✓\n' + project(ev.cwd), 4); break;
    case 'commit': start('jump', 24); say('¡Commit! 🎉', 3); break;
    case 'tests_ok': start('jump', 24); say('Tests en verde ✓', 3); break;
    case 'tests_fail': say('Tests en rojo. Lo sacamos juntos 💪', 4); break;
  }
  updateTag();
});

// ---------- mouse: los clics pasan de largo salvo sobre él o sus globos ----------
let hit = false;
function setHit(on: boolean) {
  if (on !== hit) { hit = on; api.setClickThrough(!on); }
}
const overPet = (x: number, y: number) => x >= pet.x + S && x <= pet.x + W - S && y >= pet.y + 2 * S && y <= pet.y + H;

let down: { x: number; y: number; ox: number; oy: number; moved: boolean; hist: [number, number, number][] } | null = null;
window.addEventListener('mousemove', (e) => {
  mouseX = e.clientX; mouseY = e.clientY;
  if (down) {
    if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 3) {
      down.moved = true; pet.dragging = true; canvas.classList.add('dragging');
    }
    if (down.moved) {
      pet.x = pet.px = e.clientX - down.ox; pet.y = pet.py = Math.min(floorY(), e.clientY - down.oy);
      down.hist.push([e.clientX, e.clientY, performance.now()]); if (down.hist.length > 5) down.hist.shift();
    }
    return;
  }
  setHit(overPet(e.clientX, e.clientY) || !!(e.target as Element).closest?.('.hit'));
});

canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  down = { x: e.clientX, y: e.clientY, ox: e.clientX - pet.x, oy: e.clientY - pet.y, moved: false, hist: [] };
});

let clicks = 0, clickTimer = 0;
window.addEventListener('mouseup', () => {
  if (!down) return;
  const d = down; down = null;
  if (d.moved) {                                      // lo soltaste: sale con el impulso que traía
    pet.dragging = false; canvas.classList.remove('dragging');
    const [a, b] = [d.hist[0], d.hist[d.hist.length - 1]];
    const dt = a && b ? Math.max(16, b[2] - a[2]) : 1000;
    pet.vx = a && b ? Math.max(-25, Math.min(25, ((b[0] - a[0]) / dt) * TICK)) : 0;
    pet.vy = a && b ? Math.max(-30, Math.min(20, ((b[1] - a[1]) / dt) * TICK)) : 0;
    start('idle', 60);
    return;
  }
  clicks++;
  clearTimeout(clickTimer);
  clickTimer = window.setTimeout(() => {
    if (clicks >= 3) { start('shy', 40); say('¡Ay, me da cosquillas!', 3); }
    else if (clicks === 2) openChat();
    else singleClick();
    clicks = 0;
  }, 280);
});

canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); openMenu(); });

let lastMove = '', lastLine = '';
function singleClick() {
  const moves = ['jump', 'spin', 'nod', 'shy', 'wave'].filter((m) => m !== lastMove);
  lastMove = moves[rand(moves.length)];
  start(lastMove, lastMove === 'jump' ? 24 : 30);
  const lines = [pet.busy && pet.doing ? `Claude está ${pet.doing}.` : '', '¡Hola! Aquí estoy.', 'Me alegra acompañarte.',
    'Vas muy bien. ¡Sigue así!', 'Hecho es mejor que perfecto.'].filter((l) => l && l !== lastLine);
  lastLine = lines[0].startsWith('Claude está') ? lines[0] : lines[rand(lines.length)];
  say(lastLine, 3);
}

// ---------- menú, uso y no molestar ----------
let quietUntil = 0, usage: Usage | null = null, warned = '';
const quiet = () => Date.now() < quietUntil;
const LABELS: Record<string, string> = {
  idle: 'Mirándote', walk: 'Paseando', sit: 'Sentadito', look: 'Curioseando', wave: 'Saludándote', jump: 'Saltando de alegría',
  spin: 'Dando vueltitas', nod: 'Asintiendo', shy: 'Sonrojado', happy: 'Feliz', think: 'Pensando con Claude', meditate: 'Meditando contigo',
};

function openPanel() {
  clearTimeout(bubbleTimer); clearInterval(typeTimer);
  bubbleEl.classList.remove('on'); tagEl.classList.remove('on');
  panelEl.classList.add('on');
  if (pet.state !== 'idle' && pet.state !== 'sit') start('idle', 40);
  api.focusWindow();                                  // así se cierra solo si haces clic en otra ventana
}
function closePanel(flush = true) {
  if (!panelEl.classList.contains('on')) return;
  panelEl.classList.remove('on');
  setHit(false);
  if (flush) flushQueued();
}
window.addEventListener('blur', () => closePanel());
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePanel(); });

function openMenu() {
  const status = pet.busy && pet.doing ? `Claude está ${pet.doing}` : LABELS[pet.state] || 'Paseando';
  const left = Math.ceil((quietUntil - Date.now()) / 60_000);
  const items: MenuItem[] = [
    ['\uE81C', '¿En qué íbamos?', '', remind],
    ['\uE8BD', 'Hablar', '', openChat],
    ['\uE9D5', 'Tus tareas', tasks.length ? String(tasks.length) : '', openTasks],
    ['\uE706', 'Plan de hoy', '', greet],
    ['\uE9D2', 'Tu uso de Claude', usage ? `${usage.limits[0].pct}%` : '', openUsage],
    'Cuidarte',
    ['\uE708', 'Relajarme un rato', '', offerRelax],
    focusEnd ? ['\uE916', 'Detener enfoque', `${Math.ceil((focusEnd - Date.now()) / 60_000)} min`, () => toggleFocus()]
      : ['\uE916', 'Enfoque de 25 min', '', () => toggleFocus()],
    quiet() ? ['\uE708', 'Volver a molestar', `${left} min`, () => { quietUntil = 0; start('jump', 24); say('¡Volví! Te hago compañía otra vez.', 3); }]
      : ['\uE7ED', 'No molestar', '', chooseQuiet],
    null,
    ['\uE77B', 'Lo que sé de ti', '', openAbout],
    null,
    ['\uE711', 'Cerrar Claudecito', '', () => api.quit()],
  ];
  menu(panelEl, status, items, () => closePanel(false));
  openPanel();
}

function chooseQuiet() {
  setKind(panelEl, 'choice');
  panelEl.replaceChildren(header('No molestar'), el('p', 'ask', '¿Cuánto tiempo te dejo tranquilo?'),
    el('p', 'note', 'Los permisos de Claude sí te los muestro.'));
  const row = el('div', 'row end');
  const no = el('button', '', 'Ahora no');
  no.addEventListener('click', () => closePanel());
  row.append(no);
  ([['15 min', 15], ['30 min', 30], ['1 hora', 60], ['2 horas', 120]] as const).forEach(([name, mins], i) => {
    const b = el('button', i ? 'secondary' : 'primary', name);
    b.addEventListener('click', () => {
      closePanel(false); queued = null;
      say(`Shh… no te molesto por ${name}.`, 3);
      quietUntil = Date.now() + mins * 60_000; start('sit', 200);
    });
    row.append(b);
  });
  panelEl.append(row);
  openPanel();
}

let loadingUsage = false;
async function openUsage(fresh = false) {
  loadingUsage = true;
  const draw = () => usageView(panelEl, usage, loadingUsage, () => closePanel(), () => openUsage(true));
  draw(); openPanel();
  const got = await api.usage(fresh);
  loadingUsage = false;
  if (got) usage = got;
  if (panelEl.classList.contains('usage')) draw();
}

async function checkUsage() {                         // cada 10 min; te avisa una vez si pasas el 80%
  const got = await api.usage(false);
  if (!got) return;
  usage = got;
  const hot = got.limits.find((l) => l.pct >= 80);
  const key = hot ? `${hot.name}:${Math.floor(hot.pct / 10)}` : '';
  if (hot && key !== warned) {
    warned = key;
    say(`${hot.name}: llevas ${hot.pct}% de tu uso de Claude.\nGuarda lo importante y deja lo pesado para después.`, 6);
  }
}
setTimeout(checkUsage, 15_000);
setInterval(checkUsage, 10 * 60_000);

// ---------- ¿en qué íbamos? y el chat ----------
const short = (t: string, n: number) => (t.length <= n ? t : t.slice(0, n - 1) + '…');

async function remind() {
  const s = await api.session();
  say(s ? `Estamos creando: ${short(s.first, 70)}\nLo último: ${short(s.last, 70)}` : '¡Aquí estoy! Cuando trabajes con Claude Code, te recuerdo en qué íbamos.', 6);
}

let talk: [string, string][] = [], thinking = false;
function openChat() {
  setKind(panelEl, 'chat');
  panelEl.replaceChildren(header('Claudecito', 'Sabe en qué estás trabajando', () => closePanel()));
  const log = el('div', 'log');
  const render = () => {
    const turns = talk.length ? talk.slice(-6) : [['yo', '¿Qué necesitas? Te recuerdo en qué íbamos, te ayudo con un error o te doy ánimos.']];
    log.replaceChildren(...turns.map(([who, text]) =>
      text === '…' ? el('p', 'thinking', 'Pensando…') : el(who === 'tú' ? 'div' : 'p', who === 'tú' ? 'me' : 'claude', text)));
    log.scrollTop = log.scrollHeight;
  };
  const form = el('form', 'composer') as HTMLFormElement;
  const input = document.createElement('textarea');
  input.rows = 1; input.placeholder = T('Escríbele a Claudecito'); input.maxLength = 600;
  const send = el('button', 'send icon', '\uE724') as HTMLButtonElement;
  send.type = 'submit'; send.setAttribute('aria-label', T('Enviar'));
  const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(110, input.scrollHeight)}px`; send.disabled = !input.value.trim(); };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q || thinking) return;
    const history = talk.slice(-6);
    talk = [...talk, ['tú', q], ['yo', '…']].slice(-12) as [string, string][];
    input.value = ''; grow(); render();
    thinking = true; start('think', 400);
    const ans = await api.chat(history, q);
    thinking = false; start('idle', 20);
    talk[talk.length - 1] = ['yo', ans || 'Ahora no pude hablar con Claude. Revisemos mi conexión.'];
    if (panelEl.classList.contains('chat')) render();
    else if (ans) say(short(ans, 160), 6);
  });
  form.append(input, send);
  panelEl.append(log, form);
  render(); grow(); openPanel();
  setTimeout(() => input.focus(), 60);
}

// ---------- tus tareas y el plan del día ----------
let tasks: string[] = [];
api.data().then((d) => {
  tasks = d.tasks;
  const now = new Date(), day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (d.day?.date !== day) setTimeout(greet, 2500);    // el primer saludo del día pregunta tu plan
});

/** Caja de escribir como la de Claude, con su botón. */
function composer(placeholder: string, icon: string, onSend: (text: string) => void) {
  const form = el('form', 'composer') as HTMLFormElement;
  const input = document.createElement('textarea');
  input.rows = 1; input.placeholder = T(placeholder); input.maxLength = 300;
  const send = el('button', 'send icon', icon) as HTMLButtonElement;
  send.type = 'submit';
  const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(110, input.scrollHeight)}px`; send.disabled = !input.value.trim(); };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', (e) => { e.preventDefault(); const t = input.value.trim(); if (t) { input.value = ''; grow(); onSend(t); } });
  form.append(input, send);
  setTimeout(() => { grow(); input.focus(); }, 60);   // medir cuando ya está en pantalla
  return form;
}

function openTasks() {
  setKind(panelEl, 'tasks');
  const head = header('Tus tareas', '', () => closePanel());
  const list = el('div', 'list');
  const render = () => {
    head.querySelector('.title')!.textContent = tasks.length ? `${T('Tus tareas')}  ·  ${tasks.length}` : T('Tus tareas');
    list.replaceChildren(...(tasks.length ? tasks.map((t) => {
      const row = el('button', 'task');
      row.append(el('span', 'icon check', '\uE739'), el('span', 'text'));
      row.lastChild!.textContent = t;
      row.addEventListener('click', async () => {
        row.classList.add('done'); row.firstChild!.textContent = '\uE73A';
        start('jump', 24);
        say(['¡Bien hecho!', '¡Una menos!', '¡Eres una máquina!'][rand(3)], 3);
        await new Promise((r) => setTimeout(r, 450));
        tasks = await api.doneTask(t);
        if (panelEl.classList.contains('tasks')) render();
      });
      return row;
    }) : [el('p', 'note', 'Todo listo. Agrega una tarea abajo.')]));
  };
  const add = composer('Agrega una tarea', '\uE710', async (t) => { tasks = await api.addTask(t); render(); });
  panelEl.replaceChildren(head, list, add);
  render(); openPanel();
}

async function greet() {
  const d = await api.data(), h = new Date().getHours();
  const hello = (h < 12 ? '¡Buenos días' : h < 19 ? '¡Buenas tardes' : '¡Buenas noches') + (d.name ? `, ${d.name}!` : '!');
  const s = await api.session();
  setKind(panelEl, 'choice');
  const box = composer('Escribe tu respuesta', '\uE724', async (plan) => {
    closePanel(false);
    start('think', 400);
    const got = await api.plan(plan);
    start('jump', 24);
    tasks = (await api.data()).tasks;
    const n = got?.tasks.length || 0;
    say(`${got?.message || '¡Me encanta ese plan! Vamos con todo.'}\n✓ ${n} ${n === 1 ? 'tarea' : 'tareas'} en tu lista`, 9);
  });
  const no = el('button', 'link', 'Ahora no');
  no.addEventListener('click', () => { closePanel(false); api.plan(''); say('¡Va! Aquí estoy si me necesitas.', 4); });
  const foot = el('div', 'foot');
  foot.append(no);
  panelEl.replaceChildren(header(hello, '', () => closePanel()),
    el('p', 'ask', ['¿En qué trabajaremos hoy?', '¿Qué tienes preparado para hoy?'][rand(2)]));
  if (s) panelEl.append(el('p', 'note', `La última vez estábamos en: ${short(s.first, 90)}`));
  panelEl.append(box, foot);
  pet.waveUntil = pet.t + 60;
  openPanel();
}

// ---------- cuidarte: enfoque, pausas y conocerte ----------
const FOCUS = 25 * 60_000;
let focusEnd = 0, meditateUntil = 0;
function toggleFocus() {
  if (focusEnd) { focusEnd = 0; say('Enfoque detenido.', 3); return; }
  focusEnd = Date.now() + FOCUS; start('nod', 30);
  say('25 minutos de enfoque. ¡A darle!', 4);
}
function chime() {                                    // dos notitas suaves
  const ac = new AudioContext();
  [660, 880].forEach((f, i) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = f; o.connect(g); g.connect(ac.destination);
    const at = ac.currentTime + i * 0.18;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.15, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    o.start(at); o.stop(at + 0.55);
  });
}
setInterval(() => {
  if (focusEnd && Date.now() >= focusEnd) {
    focusEnd = 0; chime(); start('jump', 24);
    say('¡Enfoque listo! Descansa 5 minutos.', 8);
  }
  if (meditateUntil && Date.now() >= meditateUntil) {
    meditateUntil = 0; start('happy', 40);
    say('Listo. ¿Más tranquilo? Seguimos cuando quieras.', 5);
  }
}, 1000);

function choice(title: string, ask: string, note: string, buttons: [string, () => void][]) {
  setKind(panelEl, 'choice');
  panelEl.replaceChildren(header(title, '', () => closePanel()), el('p', 'ask', ask));
  if (note) panelEl.append(el('p', 'note', note));
  const row = el('div', 'row end');
  buttons.forEach(([name, fn], i) => {
    const b = el('button', i === buttons.length - 1 ? 'primary' : 'secondary', name);
    b.addEventListener('click', () => { closePanel(false); fn(); });
    row.append(b);
  });
  panelEl.append(row);
  openPanel();
}

async function offerRelax() {
  const d = await api.data();
  start('happy', 30);
  choice('Un respiro', 'Hagamos una pausa. ¿Te propongo algo de lo que te gusta, ponemos música o meditamos 5 minutos?', '', [
    ['Algo que me guste', () => suggestFun(d.facts.length > 0)],
    [d.music ? `Poner ${short(d.music, 16)}` : 'Poner música', () => { api.music(d.music); start('nod', 60); say('¡A relajarnos juntos!', 4); }],
    ['Meditar', () => { meditateUntil = Date.now() + 5 * 60_000; start('meditate', 200); say('Respira conmigo… inhala… exhala…', 6); }],
  ]);
}

async function suggestFun(knowsYou: boolean) {
  if (!knowsYou) return askAbout('series');
  start('think', 400);
  const ans = await api.fun();
  start('happy', 40);
  say(ans ? short(ans, 200) : '¿Una caminata corta? Te hará bien.', 9);
}

const QUESTIONS: [string, string, string][] = [
  ['name', '¿Cómo te gusta que te llame?', 'Tu nombre o apodo'],
  ['coffee', '¿Cómo te gusta el cafecito?', 'Por ejemplo: con leche y poquita azúcar'],
  ['music', '¿Qué música te gusta para trabajar?', 'Un género, un artista o una playlist'],
  ['series', '¿Qué serie te tiene enganchado ahora?', 'Una o varias, como quieras'],
  ['creators', '¿Qué streamers o youtubers sigues?', 'Sus nombres, para saber qué te gusta ver'],
  ['movies', '¿Cuáles son tus películas favoritas?', 'Así te recomiendo cosas que te van a gustar'],
  ['relax_music', '¿Y qué música te relaja?', 'La pondré cuando necesitemos un respiro'],
  ['snack', '¿Cuál es tu snack favorito?', ''],
  ['break', '¿Qué te gusta hacer en tus descansos?', ''],
  ['best_time', '¿A qué hora del día rindes más?', ''],
  ['motivation', '¿Qué te anima cuando estás cansado?', ''],
  ['dream', '¿Qué sueño quieres cumplir con lo que creas?', ''],
];
const REACTIONS: Record<string, string> = {
  name: '¡Encantado, {a}!', coffee: '¡Anotado! Café {a}, como te gusta.', music: '¡Buena elección! La tendré en cuenta.',
  relax_music: '¡Perfecto! La pondré cuando descansemos.', snack: '¡Mmm, {a}! Qué rico.', dream: 'Lo vamos a lograr juntos.',
};

async function askAbout(key?: string) {
  const d = await api.data();
  const q = QUESTIONS.find(([k]) => (key ? k === key : !d.known.includes(k)));
  if (!q) { say('¡Ya me contaste todo!', 3); return; }
  const [k, question, hint] = q;
  setKind(panelEl, 'choice');
  const box = composer(hint || 'Escribe tu respuesta', '\uE724', async (a) => {
    closePanel(false);
    await api.learn(k, a);
    start('jump', 24);
    say(T(REACTIONS[k] || '¡Anotado! Ya te conozco un poquito más.').replace('{a}', a), 4);
  });
  const no = el('button', 'link', 'Ahora no');
  no.addEventListener('click', () => { closePanel(false); say('¡Va! Otro día me cuentas.', 3); });
  const foot = el('div', 'foot'); foot.append(no);
  panelEl.replaceChildren(header('Conociéndote', '', () => closePanel()), el('p', 'ask', question), box, foot);
  pet.waveUntil = pet.t + 40;
  openPanel();
}

async function openAbout() {
  const d = await api.data();
  setKind(panelEl, 'about');
  const list = el('div', 'facts');
  if (!d.facts.length) list.append(el('p', 'note', 'Todavía nada. ¡Cuéntame de ti!'));
  for (const [label, value] of d.facts) {
    const row = el('div', 'fact');
    row.append(el('span', 'label', label), el('span', 'value'));
    row.lastChild!.textContent = value;                // lo que escribiste, tal cual
    list.append(row);
  }
  const forget = el('button', 'secondary', 'Olvidar todo');
  forget.addEventListener('click', async () => { await api.forget(); closePanel(false); say('Listo, lo olvidé todo. Empezamos de cero.', 4); });
  const ask = el('button', 'primary', 'Pregúntame algo');
  ask.addEventListener('click', () => askAbout());
  const row = el('div', 'row end'); row.append(forget, ask);
  panelEl.replaceChildren(header('Lo que sé de ti', 'Solo se guarda en esta PC', () => closePanel()), list, row);
  openPanel();
}

// ---------- bucle ----------
pet.y = pet.py = floorY(); pet.x = pet.px = window.innerWidth * 0.7;
let acc = 0, last = performance.now();
function frame(now: number) {
  acc += Math.min(250, now - last); last = now;
  while (acc >= TICK) { step(); acc -= TICK; }
  draw(acc / TICK);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
setInterval(updateTag, 1000);
setTimeout(() => say('¡Hola! Soy Claudecito', 3), 800);
