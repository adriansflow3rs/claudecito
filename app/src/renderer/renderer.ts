// La mascota: lógica a 20 pasos por segundo (como la versión en Python) y dibujo a 60 cuadros, suavizado entre pasos.
import { petRows, outfitPixels, PAL, S, COLS } from './sprite.js';
import { T, askWords, doingWords, setLang } from './words.js';
import { SPARK, el, header, menu, usageView, setKind, Usage, MenuItem } from './panels.js';

interface Win { id: number; x: number; y: number; w: number; h: number }
interface Area { x: number; y: number; w: number; h: number }
interface ClaudeEvent { e: string; tool?: string; what?: string; detail?: string; cwd?: string; t: number }
declare global {
  interface Window {
    claudecito: {
      onEvent(cb: (ev: ClaudeEvent) => void): void;
      onWindows(cb: (m: { fg: number; wins: Win[] }) => void): void;
      displays(): Promise<Area[]>;
      onDisplays(cb: (a: Area[]) => void): void;
      setClickThrough(on: boolean): void;
      quit(): void;
      focusWindow(): void;
      usage(fresh?: boolean): Promise<Usage | null>;
      session(): Promise<{ first: string; last: string; cwd: string } | null>;
      chat(history: [string, string][], q: string): Promise<string | null>;
      data(): Promise<{ tasks: string[]; day?: { date: string; plan: string }; name: string; facts: [string, string][]; known: string[]; music: string;
        coffee: string; evening: boolean; asked: { n: number; skip: string[] } }>;
      learn(key: string, value: string): Promise<boolean>;
      forget(): Promise<boolean>;
      fun(evening?: boolean): Promise<string | null>;
      idle(): Promise<number>;
      asked(key: string, answered: boolean): Promise<boolean>;
      eveningDone(): Promise<boolean>;
      music(taste: string): void;
      addTask(t: string): Promise<string[]>;
      doneTask(t: string): Promise<string[]>;
      plan(p: string): Promise<{ message: string; tasks: string[] } | null>;
      focusClaude(): void;
      settings(): Promise<{ settings: Record<string, string>; theme: string }>;
      setSetting(k: string, v: string): Promise<boolean>;
      setTheme(m: string): Promise<boolean>;
    };
  }
}
const api = window.claudecito;

const TICK = 50, GRAVITY = 1.3, WALK = 2.5;
const W = COLS * S, H = 14 * S;                       // la mascota: 18 x 14 pixeles
const HEAD = 4 * S, SIDE = 6 * S;                     // lugar arriba (gorrito) y a los lados (pelota, mariposa, corazón)
const canvas = document.getElementById('pet') as HTMLCanvasElement;
canvas.height = H + HEAD; canvas.width = W + 2 * SIDE;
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
  busy: false, doing: '', doingAt: 0, moving: false,
};
// ---------- tus monitores: la ventana los cubre todos; cada uno tiene su piso (su barra de tareas) ----------
let areas: Area[] = [{ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }];
/** El monitor bajo x (o el más cercano, si x cae en un hueco entre monitores). */
function areaAt(x: number) {
  return areas.find((a) => x >= a.x && x < a.x + a.w) ??
    areas.reduce((b, a) => (Math.abs(x - (a.x + a.w / 2)) < Math.abs(x - (b.x + b.w / 2)) ? a : b));
}
const floorAt = (x: number) => { const a = areaAt(x); return a.y + a.h - H + S; };   // la fila de sombra queda bajo sus pies
const floorY = () => floorAt(pet.x + W / 2);
let placed = false;
function setAreas(a: Area[]) {
  if (!a.length) return;
  areas = a;
  if (!placed) { placed = true; pet.x = pet.px = a[0].x + a[0].w * 0.7; pet.y = pet.py = groundY = floorY(); }   // empieza en el principal
}
api.displays().then(setAreas);
api.onDisplays(setAreas);
let groundY = 0;                                       // el piso bajo él ahora: la barra de tareas o una ventana
const onGround = () => pet.y >= groundY - 0.5;

// ---------- tus ventanas: camina encima, trepa por sus costados y se esconde detrás ----------
let wins: Win[] = [], perchId = 0, standId = 0;
let switches: number[] = [];
api.onWindows((m) => {
  wins = m.wins;
  if (m.fg !== -1 && m.fg !== perchId) switches = [...switches.filter((s) => Date.now() - s < 600_000), Date.now()];   // saltas de ventana en ventana
  if (m.fg !== -1) perchId = m.fg;
});   // si la activa es él, deja la de antes
const winById = (id: number) => (id ? wins.find((w) => w.id === id) : undefined);
const topOf = (r: Win) => r.y - H + S;                   // dónde queda él parado encima de esa ventana
const centerX = () => pet.x + W / 2;
const inside = (r: Win, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
/** ¿Otra ventana de más adelante tapa ese punto de r? Entonces él no lo puede usar. */
const covered = (r: Win, x: number, y: number) => wins.slice(0, wins.indexOf(r)).some((o) => inside(o, x, y));

/** [piso, ventana] bajo sus pies: la ventana activa o a la que se subió, si está justo debajo; si no, la barra de tareas. */
function ground(): [number, number] {
  let g = floorY(), on = 0;
  for (const id of [perchId, standId]) {
    const r = winById(id), slack = id === standId ? 60 : 2;   // si la ventana sube un poco, la sigue
    if (r && r.y > 60 && r.x < centerX() && centerX() < r.x + r.w && pet.y <= topOf(r) + slack && topOf(r) < g) [g, on] = [topOf(r), id];
  }
  return [g, on];
}

function start(state: string, ticks: number) {
  pet.state = state; pet.until = pet.t + ticks; pet.t0 = pet.t;
  if (state === 'jump' && onGround()) pet.vy = -13;
}

const WEIGHTS: Record<string, number> = { idle: 2, walk: 3, sit: 1, look: 0.8, wave: 0.4, jump: 0.3, spin: 0.3, nod: 0.3, shy: 0.2 };
const pick = <X>(xs: X[], w: (x: X) => number) => {
  let r = Math.random() * xs.reduce((a, x) => a + w(x), 0);
  return xs.find((x) => (r -= w(x)) < 0) ?? xs[0];
};
const between = (a: number, b: number) => a + Math.random() * (b - a);

// Trepar como arañita: camina hasta el costado de una ventana (o el borde de la pantalla), sube, se queda pegado y decide.
interface Climb { x: number; face: number; top: number; id: number; rect: Win | null; goal: number; end: number }
let cl: Climb | null = null;
function climbPlan(): Climb | null {
  const cx = centerX(), floor = floorY(), onFloor = Math.abs(pet.y - floor) <= 2, wa = areaAt(cx);
  const stand = winById(standId), onTop = !!stand && Math.abs(pet.y - topOf(stand)) <= 2;
  const list = onTop ? [stand!] : onFloor ? wins.filter((r) => Math.abs(cx - (r.x + r.w / 2)) < 900) : [];
  const walls: [number, number, number, Win | null][] = [];   // [x donde se pega, hacia dónde mira, cima, ventana]
  for (const r of list) {
    if (r.y < wa.y + 120 || topOf(r) > floor) continue;
    for (const sd of [-1, 1]) {                       // por fuera de la ventana, mirando hacia ella
      if (covered(r, sd < 0 ? r.x : r.x + r.w, r.y + 10)) continue;
      const tx = (sd < 0 ? r.x : r.x + r.w) + sd * 8 * S - W / 2;
      if (tx >= wa.x && tx <= wa.x + wa.w - W) walls.push([tx, -sd, topOf(r), r]);
    }
  }
  if (onFloor) walls.push([wa.x - 3 * S, -1, wa.y + H, null], [wa.x + wa.w - W + 3 * S, 1, wa.y + H, null]);   // los bordes del monitor
  if (!walls.length) return null;
  const [x, face, top, r] = pick(walls, (w) => 1 / (60 + Math.abs(pet.x - w[0])));   // mejor lo que está cerca
  const hi = top + H * 0.6, lo = floor - H * 0.6;
  const goal = onTop ? (lo > hi ? between(hi, lo) : floor) : r && Math.random() < 0.3 ? top : lo > hi ? between(hi, lo) : top;
  return { x, face, top, id: r?.id ?? 0, rect: r ? { ...r } : null, goal, end: pet.t + 3000 };
}

function climbStep() {
  const c = cl, p = c && winById(c.id);
  const moved = c?.rect && (!p || Math.abs(p.x - c.rect.x) + Math.abs(p.y - c.rect.y) + Math.abs(p.w - c.rect.w) > 6);
  if (!c || moved || pet.t > c.end || busyUI()) { cl = null; start('idle', 30); pet.vy = 0.1; return; }   // se suelta y cae
  const floor = floorY();
  if (Math.abs(pet.x - c.x) > 3 && pet.state === 'climb' && (Math.abs(pet.y - floor) <= 2 || Math.abs(pet.y - c.top) <= 2)) {
    pet.dir = c.x > pet.x ? 1 : -1;                   // todavía camina hacia la pared
    pet.x += pet.dir * Math.min(WALK, Math.abs(c.x - pet.x)); pet.moving = true;
    return;
  }
  pet.x = c.x; pet.dir = c.face;
  if (pet.state === 'cling') {                        // pegadito a la pared, mirando alrededor
    if (pet.t < pet.until) return;
    const r = Math.random(), hi = c.top + H * 0.6, lo = floor - H * 0.6;
    if (r < 0.3 && pet.y - hi > 20) c.goal = between(hi, pet.y - 10);   // un poco más arriba
    else if (r < 0.5 && c.rect) c.goal = c.top;                          // hasta arriba de la ventana
    else if (r < 0.7 && lo - pet.y > 20) c.goal = between(pet.y + 10, lo);
    else if (r < 0.85) c.goal = floor;
    else {                                                               // se suelta de un saltito
      cl = null; start('happy', 20);
      pet.vx = -c.face * between(1.5, 3); pet.vy = -4;
      return;
    }
    start('climb', 1e9);
    return;
  }
  pet.moving = true;
  const step = c.goal < pet.y ? 2 : 3;                // baja más rápido que sube
  pet.y += Math.max(-step, Math.min(step, c.goal - pet.y));
  if (Math.abs(pet.y - c.goal) > 0.5) return;
  if (c.goal === c.top && c.rect) {                   // llegó arriba: se sube encima
    pet.x += c.face * 14 * S; standId = c.id; cl = null; start('happy', 25);
  } else if (c.goal >= floor - 1) { cl = null; start('idle', 30); }
  else start('cling', 80 + rand(240));
}

// Esconderse detrás de una ventana: entra caminando, espera, se asoma a mirarte y a veces vuelve a esconderse.
interface Peek { id: number; rect: Win; side: number; phase: 'go' | 'in' | 'hide' | 'out' | 'look' | 'leave'; until: number }
let pk: Peek | null = null;
function peekPlan(): Peek | null {
  const cx = centerX(), z = (id: number) => wins.findIndex((w) => w.id === id);
  const options = wins.filter((r) => r.id !== standId && (!standId || z(r.id) < z(standId)) &&   // solo las que están delante
    r.y <= pet.y + 3 * S && r.y + r.h >= pet.y + H - 4 * S && (cx < r.x || cx > r.x + r.w) && Math.min(Math.abs(cx - r.x), Math.abs(cx - r.x - r.w)) < 700 &&
    !covered(r, cx < r.x ? r.x : r.x + r.w, pet.y + H / 2));             // el borde por donde se asoma tiene que verse
  if (!options.length) return null;
  const r = options[rand(options.length)];
  return { id: r.id, rect: { ...r }, side: cx < r.x ? -1 : 1, phase: 'go', until: 0 };
}
const peekX = (p: Peek, where: number) => (p.side < 0 ? p.rect.x : p.rect.x + p.rect.w) + p.side * where - W / 2;
const hidden = () => pet.state === 'peek' && pk && pk.phase !== 'go' ? pk.rect : null;   // lo que la ventana le tapa

function peekStep() {
  const p = pk, r = p && winById(p.id);
  if (!p || !r || r.x !== p.rect.x || r.y !== p.rect.y || r.w !== p.rect.w || r.h !== p.rect.h || busyUI()) { pk = null; start('idle', 30); return; }
  const to = (x: number) => {                         // camina hacia x; true cuando llegó
    if (Math.abs(pet.x - x) <= 2) { pet.x = x; return true; }
    pet.dir = x > pet.x ? 1 : -1; pet.x += pet.dir * Math.min(WALK, Math.abs(x - pet.x)); pet.moving = true;
    return false;
  };
  const out = peekX(p, W / 2 + 2), inside = peekX(p, -(W / 2 + 4)), peek = peekX(p, -2 * S);
  if (p.phase === 'go' && to(out)) p.phase = 'in';
  else if (p.phase === 'in' && to(inside)) { p.phase = 'hide'; p.until = pet.t + 40 + rand(80); }
  else if (p.phase === 'hide' && pet.t >= p.until) p.phase = 'out';
  else if (p.phase === 'out' && to(peek)) {
    p.phase = 'look'; p.until = pet.t + 50 + rand(60); pet.dir = p.side;
    if (Math.random() < 0.3) say('👀', 2);
  } else if (p.phase === 'look' && pet.t >= p.until) {
    if (Math.random() < 0.35) p.phase = 'in';         // otra vez a esconderse
    else p.phase = 'leave';
  } else if (p.phase === 'leave' && to(out)) {
    pk = null; start('happy', 20);
    if (Math.random() < 0.4) say('¡Aquí estoy!', 2);
  }
}
const busyUI = () => panelEl.classList.contains('on') || permEl.classList.contains('on') || quiet();

function think() {
  if (quiet()) { start('sit', 200); return; }                  // no molestar: sentadito y quieto
  if (Date.now() < meditateUntil) { start('meditate', 200); return; }
  if (focusEnd) { start(Math.random() < 0.7 ? 'idle' : 'sit', 100); return; }   // en enfoque no se pasea
  if (panelEl.classList.contains('on') || permEl.classList.contains('on')) { start('idle', 40); return; }   // te espera quieto
  const plan = climbPlan(), hide = peekPlan();
  const k = ({ Poco: 0.35, Mucho: 1.8 } as Record<string, number>)[opt('move')] ?? 1;   // cuánto se mueve
  const weights: Record<string, number> = {
    ...WEIGHTS, walk: WEIGHTS.walk * k,
    climb: plan && opt('climb') === 'Sí' ? 1.2 * k : 0, peek: hide && opt('hide') === 'Sí' ? 1 * k : 0,
    ball: 0.6 * k, butterfly: 0.4,
    chase: opt('chase') === 'Sí' && Math.abs(mouseX - centerX()) < 500 && Math.abs(mouseY - pet.y) < 300 ? 1.2 * k : 0,   // tu mouse anda cerca
  };
  const pick = pickKey(weights);
  if (pick === 'climb') { cl = plan; start('climb', 1e9); return; }
  if (pick === 'peek') { pk = hide; start('peek', 1e9); return; }
  if (pick === 'walk') pet.dir = Math.random() < 0.5 ? -1 : 1;
  if (pick === 'ball') pet.dir = Math.random() < 0.5 ? -1 : 1;
  const ticks: Record<string, number> = { idle: 60 + rand(80), walk: 40 + rand(70), sit: 100 + rand(120), look: 60,
    chase: 80 + rand(80), ball: 80 + rand(80), butterfly: 90 };
  start(pick, ticks[pick] ?? 30 + rand(10));
}
const rand = (n: number) => Math.floor(Math.random() * n);
const pickKey = (w: Record<string, number>) => pick(Object.keys(w), (k) => w[k]);

// ---------- un paso de lógica ----------
function step() {
  pet.px = pet.x; pet.py = pet.y; pet.t++;
  if (pet.t > pet.blinkUntil + 60 && Math.random() < 0.02) pet.blinkUntil = pet.t + 3;
  pet.moving = false;
  if (pet.dragging) return;
  if (pet.state === 'climb' || pet.state === 'cling') { climbStep(); groundY = 1e9; return; }   // pegado a la pared
  if (pet.t >= pet.until) think();

  const [floor, on] = ground();
  groundY = floor;
  if (pet.y < floor - 0.5 || pet.vy < 0) {            // en el aire: cae
    pet.vy += GRAVITY;
    pet.y = Math.min(floor, pet.y + pet.vy);
    pet.x += pet.vx;
    if (pet.y >= floor) {                             // aterriza
      if (pet.vy > 8) pet.squashUntil = pet.t + 3;
      if (pet.vy > 15) start('dizzy', 70);            // caída grande: queda mareado
      pet.vy = 0; pet.vx = 0; standId = on;
    }
  } else {
    pet.y = floor; standId = on;                      // si la ventana se mueve, se va con ella
    if (pet.state === 'walk' || pet.state === 'ball') { pet.x += pet.dir * WALK; pet.moving = true; }
    else if (pet.state === 'peek') peekStep();
    else if (pet.state === 'chase') {                 // camina hasta quedar bajo tu mouse y salta a atraparlo
      const dx = mouseX - centerX();
      if (Math.abs(dx) > 24) { pet.dir = dx > 0 ? 1 : -1; pet.x += pet.dir * WALK; pet.moving = true; }
      else if (Math.random() < 0.02) pet.vy = -7;
    } else if (pet.state === 'butterfly' && pet.until - pet.t === 14) pet.vy = -8;   // ¡intenta atrapar la mariposa!
    if (!standId && floorAt(centerX()) < pet.y - 2) { pet.x = pet.px; pet.dir = -pet.dir; }   // el otro monitor está más alto: es pared
    startleCheck();
  }
  const left = Math.min(...areas.map((a) => a.x)), maxX = Math.max(...areas.map((a) => a.x + a.w)) - W;
  if (pet.x < left || pet.x > maxX) {                 // rebota en el borde de tus monitores
    pet.x = Math.max(left, Math.min(maxX, pet.x));
    pet.dir = pet.x <= left ? 1 : -1; pet.vx = -pet.vx * 0.5;
  }
}

// ---------- jugar con tu mouse ----------
let lastMouse: [number, number] = [-1, -1], lastStartle = 0;
function startleCheck() {                            // si pasas el mouse muy rápido junto a él, se asusta de un saltito
  const speed = lastMouse[0] < 0 ? 0 : Math.abs(mouseX - lastMouse[0]) + Math.abs(mouseY - lastMouse[1]);
  lastMouse = [mouseX, mouseY];
  const near = Math.abs(mouseX - centerX()) < 110 && Math.abs(mouseY - pet.y - H / 2) < 90;
  if (speed > 120 && near && Date.now() - lastStartle > 20_000 && opt('chase') === 'Sí' &&
      ['idle', 'walk', 'sit', 'look', 'chase', 'ball'].includes(pet.state)) {
    lastStartle = Date.now(); start('startle', 24); pet.vy = -6;
  }
}
let strokeX = -1, strokeWay = 0, strokes: number[] = [], heartUntil = 0;
function stroke(x: number) {                         // pasar el mouse de un lado a otro sobre él es acariciarlo
  if (pet.dragging || ['climb', 'cling', 'peek', 'pet'].includes(pet.state)) return;
  if (strokeX < 0) strokeX = x;
  const d = x - strokeX;
  if (Math.abs(d) < 4) return;
  const way = d > 0 ? 1 : -1, now = Date.now();
  strokeX = x;
  if (way !== strokeWay) strokes = [...strokes.filter((s) => now - s < 1500), now];   // cambió de dirección: una caricia
  strokeWay = way;
  if (strokes.length >= 4) { strokes = []; start('pet', 80); heartUntil = pet.t + 50; }
}

// ---------- dibujo ----------
function draw(alpha: number) {
  const x = pet.px + (pet.x - pet.px) * alpha, y = pet.py + (pet.y - pet.py) * alpha;
  canvas.style.transform = `translate(${Math.round(x) - SIDE}px, ${Math.round(y) - HEAD}px)`;
  const ground = onGround() && !pet.dragging;
  const moving = pet.moving && !pet.dragging;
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
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W + 2 * SIDE, H + HEAD); ctx.translate(SIDE, HEAD);
  const top = (13 - rows.length) * S - bob;
  if (ground) {                                       // sombrita
    ctx.fillStyle = 'rgba(0,0,0,.16)';
    ctx.beginPath(); ctx.ellipse(W / 2, 13 * S + 1, 7 * S, S * 0.8, 0, 0, Math.PI * 2); ctx.fill();
  }
  rows.forEach((row, ry) => [...row].forEach((ch, rx) => {
    if (ch === '.') return;
    ctx.fillStyle = PAL[ch]; ctx.fillRect(rx * S, top + ry * S, S, S);
  }));
  for (const [px, py, c] of outfitPixels(outfit())) { ctx.fillStyle = c; ctx.fillRect(px * S, top + py * S, S, S); }
  if (pet.state === 'jump' || (pet.state === 'happy' && t % 20 < 10)) sparkle(t);
  extras(t, top);
  if (pending && !quiet()) hintBubble(t, top);
  if (focusEnd) {                                     // barrita del enfoque sobre su cabeza
    const left = Math.max(0, (focusEnd - Date.now()) / FOCUS);
    ctx.fillStyle = '#f3d9cc'; ctx.fillRect(4 * S, top - 6, 10 * S, 3);
    ctx.fillStyle = '#e5534b'; ctx.fillRect(4 * S, top - 6, 10 * S * left, 3);
  }
  if (pet.state === 'meditate') {                     // aura tranquila que respira
    ctx.fillStyle = `rgba(217,119,87,${0.12 + 0.1 * Math.sin(t / 10)})`;
    ctx.beginPath(); ctx.ellipse(W / 2, top + 5 * S, 8.5 * S, 5 * S, 0, 0, Math.PI * 2); ctx.fill();
  }
  const r = hidden();
  if (r) ctx.clearRect(r.x - Math.round(x), r.y - Math.round(y), r.w, r.h);   // la parte que queda detrás de la ventana
  placeOverlays(x, y);
}

let mouseX = -1, mouseY = -1;
function lookDir(x: number) {
  if ((pet.state === 'idle' || pet.state === 'chase') && mouseX >= 0) {
    const dx = mouseX - (x + W / 2);
    return dx < -40 ? -1 : dx > 40 ? 1 : 0;
  }
  if (pet.state === 'look') return [-1, 0, 1, 0][Math.floor(pet.t / 15) % 4];
  if (pet.state === 'spin') return [-1, 1][Math.floor(pet.t / 4) % 2];
  if (pet.state === 'cling') return [pet.dir, 0, -pet.dir, 0][Math.floor(pet.t / 25) % 4];
  if (pet.state === 'butterfly') { const c = Math.cos((pet.t - pet.t0) / 7); return c > 0.3 ? 1 : c < -0.3 ? -1 : 0; }
  if (['walk', 'climb', 'peek', 'ball'].includes(pet.state)) return pet.dir;
  return 0;
}

const HEART = ['.pp.pp.', 'ppppppp', '.ppppp.', '..ppp..', '...p...'];
/** Lo que acompaña a cada juego: estrellitas del mareo, el ¡!, la mariposa, la pelota y el corazoncito. */
function extras(t: number, top: number) {
  const st = pet.state;
  if (st === 'dizzy') {
    ctx.fillStyle = '#f2c94c'; ctx.font = '10px "Segoe UI Symbol"'; ctx.textAlign = 'center';
    for (let i = 0; i < 3; i++) { const a = t / 5 + i * 2.1; ctx.fillText('✦', (9 + 7 * Math.cos(a)) * S, top - 3 + 3 * Math.sin(a)); }
  } else if (st === 'startle') {
    ctx.fillStyle = PAL['#']; ctx.font = 'bold 15px "Segoe UI"'; ctx.textAlign = 'center';
    ctx.fillText('!', 9 * S, top - 4);
  } else if (st === 'butterfly') {                    // mariposita que vuela a su alrededor y aletea
    const a = (t - pet.t0) / 7, bx = (9 + 12 * Math.cos(a)) * S, by = top - 2 * S + 2 * S * Math.sin(2 * a), w = (t >> 1) % 2 ? 3 : 1;
    ctx.fillStyle = '#9fd3ff';
    for (const dx of [-w - 3, w]) ctx.fillRect(bx + dx, by, 3, w + 2);
    ctx.fillStyle = PAL.K; ctx.fillRect(bx - 1, by, 2, 5);
  } else if (st === 'coffee') {                       // cafecito con vapor
    const my = Math.floor(t / 12) % 3 === 0 ? 2 : 4;
    for (const x of [16, 17]) { ctx.fillStyle = '#6b4226'; ctx.fillRect(x * S, top + my * S, S, S); ctx.fillStyle = '#ffffff'; ctx.fillRect(x * S, top + (my + 1) * S, S, S); }
    ctx.fillStyle = '#c8c2b4'; ctx.fillRect(18 * S, top + (my + 1) * S, S, S);
    ctx.fillStyle = '#b8b2a4'; ctx.fillRect((16 + Math.floor(t / 6) % 2) * S, top + (my - 1 - Math.floor(t / 12) % 2) * S, S, S);
  } else if (st === 'ball') {                         // su pelotita, rodando delante de él
    const col = pet.dir > 0 ? 18 : -3, spin = Math.floor(t / 3) % 2, hop = Math.floor(t / 6) % 3 === 0 ? 1 : 0;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      ctx.fillStyle = (dx + dy + spin) % 2 ? PAL['#'] : '#ffffff';
      ctx.fillRect((col + dx) * S, (11 + dy - hop) * S, S, S);
    }
  }
  if (t < heartUntil) {                               // corazoncito que sube
    const hy = Math.max(-HEAD, top + 8 - (50 - (heartUntil - t)) * 0.6);
    ctx.fillStyle = PAL.p;
    HEART.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') ctx.fillRect(18 * S + x * 3, hy + y * 3, 3, 3); }));
  }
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
    const a = areaAt(cx);                             // dentro del monitor donde está él
    const left = Math.max(a.x + 8, Math.min(a.x + a.w - w - 8, cx - w / 2));
    const top = Math.max(a.y + 8, above - h);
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
const overPet = (x: number, y: number) => !(hidden() && inside(hidden()!, x, y)) && x >= pet.x + S && x <= pet.x + W - S && y >= pet.y + 2 * S && y <= pet.y + H;

let down: { x: number; y: number; ox: number; oy: number; moved: boolean; hist: [number, number, number][] } | null = null;
window.addEventListener('mousemove', (e) => {
  mouseX = e.clientX; mouseY = e.clientY;
  if (down) {
    if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 3) {
      down.moved = true; pet.dragging = true; canvas.classList.add('dragging');
      cl = pk = null; standId = 0;
    }
    if (down.moved) {
      pet.x = pet.px = e.clientX - down.ox; pet.y = pet.py = Math.min(floorY(), e.clientY - down.oy);
      down.hist.push([e.clientX, e.clientY, performance.now()]); if (down.hist.length > 5) down.hist.shift();
    }
    return;
  }
  const over = overPet(e.clientX, e.clientY);
  if (over && !wasOver && pending) reveal();          // le pasas el mouse: te dice lo que tenía guardado
  wasOver = over;
  if (over) stroke(e.clientX); else strokeX = -1;
  setHit(over || !!(e.target as Element).closest?.('.hit'));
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
let wasOver = false;
function singleClick() {
  if (pending) { reveal(); return; }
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
  spin: 'Dando vueltitas', dizzy: 'Mareado', pet: 'Disfrutando tus caricias', startle: 'Asustado',
  chase: 'Persiguiendo tu mouse', butterfly: 'Mirando una mariposa', ball: 'Jugando con su pelota', climb: 'Trepando como arañita', cling: 'Colgado de una ventana', peek: 'Jugando a las escondidas', nod: 'Asintiendo', shy: 'Sonrojado', happy: 'Feliz', coffee: 'Tomando cafecito', think: 'Pensando con Claude', meditate: 'Meditando contigo',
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
    ['\uE713', 'Ajustes', '', openSettings],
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
function chime() {                                    // dos notitas suaves, si activaste los sonidos
  if (opt('sounds') !== 'Sí') return;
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
  lastRelax = Date.now();
  start('happy', 30);
  choice('Un respiro', 'Hagamos una pausa. ¿Te propongo algo de lo que te gusta, ponemos música o meditamos 5 minutos?', stressReason(), [
    ['Algo que me guste', () => suggestFun(d.facts.length > 0)],
    [d.music ? `Poner ${short(d.music, 16)}` : 'Poner música', () => { api.music(d.music); rest(15); start('nod', 60); say('¡A relajarnos juntos!', 4); }],
    ['Meditar', () => { rest(5); meditateUntil = Date.now() + 5 * 60_000; start('meditate', 200); say('Respira conmigo… inhala… exhala…', 6); }],
  ]);
}

async function suggestFun(knowsYou: boolean, evening = false) {
  if (!knowsYou) return askAbout('series');
  start('think', 400);
  const ans = await api.fun(evening);
  rest(15); start('happy', 40); heartUntil = pet.t + 50;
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
  const q = QUESTIONS.find(([k]) => (key ? k === key : !d.known.includes(k) && !d.asked.skip.includes(k)));
  if (!q) { say('¡Ya me contaste todo!', 3); return; }
  const [k, question, hint] = q;
  setKind(panelEl, 'choice');
  const box = composer(hint || 'Escribe tu respuesta', '\uE724', async (a) => {
    closePanel(false);
    await api.learn(k, a); api.asked(k, true);
    start('jump', 24); heartUntil = pet.t + 50;
    say(T(REACTIONS[k] || '¡Anotado! Ya te conozco un poquito más.').replace('{a}', a), 4);
  });
  const no = el('button', 'link', 'Ahora no');
  no.addEventListener('click', () => { closePanel(false); api.asked(k, false); say('¡Va! Otro día me cuentas.', 3); });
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
pet.x = pet.px = window.innerWidth * 0.7; pet.y = pet.py = groundY = floorY();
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

// ---------- ajustes: los mismos que la versión en Python, guardados en el mismo archivo ----------
const PREFS: [string, string, string[]][] = [      // [clave, nombre, opciones; la primera es la de siempre]
  ['move', 'Cuánto se mueve', ['Normal', 'Poco', 'Mucho']],
  ['climb', 'Trepar ventanas', ['Sí', 'No']],
  ['chase', 'Jugar con tu mouse', ['Sí', 'No']],
  ['hide', 'Esconderse tras ventanas', ['Sí', 'No']],
  ['sounds', 'Sonidos', ['No', 'Sí']],
  ['outfit', 'Ropita', ['Automática', 'Ninguna', 'Gorrito', 'Lentes', 'Audífonos']],
  ['lang', 'Idioma / Language', ['Automático', 'Español', 'English']],
];
const THEMES: Record<string, string> = { auto: 'Automático', light: 'Claro', dark: 'Oscuro' };
let prefs: Record<string, string> = {}, theme = 'auto';
function opt(key: string) {
  const options = PREFS.find((p) => p[0] === key)![2];
  return options.includes(prefs[key]) ? prefs[key] : options[0];
}
function outfit() {                                  // automática: gorrito en diciembre
  const o = opt('outfit');
  return o === 'Automática' ? (new Date().getMonth() === 11 ? 'Gorrito' : 'Ninguna') : o;
}
api.settings().then((s) => { prefs = s.settings || {}; theme = s.theme in THEMES ? s.theme : 'auto'; setLang(opt('lang')); });

function openSettings() {
  setKind(panelEl, 'menu');
  panelEl.replaceChildren(header('Ajustes', 'Toca una opción para cambiarla', () => closePanel()));
  const row = (label: string, value: string, next: () => Promise<unknown>) => {
    const b = el('button', 'item');
    b.append(el('span', 'label', label), el('span', 'extra', value));
    b.addEventListener('click', async () => { await next(); openSettings(); });
    panelEl.append(b);
  };
  for (const [key, label, options] of PREFS) {
    row(label, opt(key), () => {
      const v = options[(options.indexOf(opt(key)) + 1) % options.length];
      prefs = { ...prefs, [key]: v };
      if (key === 'lang') setLang(v);
      if (key === 'sounds' && v === 'Sí') chime();   // para que oigas cómo suena
      return api.setSetting(key, v);
    });
  }
  row('Tema', THEMES[theme], () => {
    const order = Object.keys(THEMES);
    theme = order[(order.indexOf(theme) + 1) % order.length];
    return api.setTheme(theme);
  });
  const done = el('button', 'primary', 'Listo');
  done.addEventListener('click', () => closePanel());
  const end = el('div', 'row end'); end.append(done);
  panelEl.append(end);
  openPanel();
}

// ---------- cuidarte solito: no interrumpe; te hace señas y te lo dice cuando lo miras ----------
let pending: { fn: () => void; icon: string; at: number } | null = null;
const started = Date.now();
let activeSince = started, lastRelax = started, lastCoffee = started, relaxUntil = 0;
let lastQuestion = started - 80 * 60_000;            // la primera pregunta, a los 10 minutos
const ASK_EVERY = 90 * 60_000, COFFEE_EVERY = 150 * 60_000, RELAX_EVERY = 60 * 60_000, STRESS_WORK = 90 * 60_000;

function hint(fn: () => void, icon: string) { pending = { fn, icon, at: Date.now() }; }
function reveal() {
  if (!pending) return;
  const { fn, icon } = pending;
  pending = null;
  if (icon === '♥') heartUntil = pet.t + 50;
  start('happy', 25);
  fn();
}
function rest(min: number) { relaxUntil = Date.now() + min * 60_000; activeSince = Date.now(); }   // una pausa cuenta como descanso

let cssAt = 0, surface = '#fff', line = '#ddd';
function hintBubble(t: number, top: number) {        // globito con un ícono: tengo algo que decirte
  if (!cssAt || t - cssAt > 40) {
    const cs = getComputedStyle(document.documentElement);
    surface = cs.getPropertyValue('--surface').trim() || surface; line = cs.getPropertyValue('--line').trim() || line; cssAt = t;
  }
  const bx = 16 * S, by = top - 22 - (Math.floor(t / 8) % 2 ? 2 : 0);
  ctx.fillStyle = surface; ctx.strokeStyle = line; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(bx + 0.5, by + 0.5, 26, 18, 7); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(bx + 5, by + 18); ctx.lineTo(bx + 3, by + 23); ctx.lineTo(bx + 11, by + 18); ctx.fill();
  ctx.fillStyle = PAL['#']; ctx.font = 'bold 11px "Segoe UI Symbol"'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(pending!.icon, bx + 13, by + 10);
  ctx.textBaseline = 'alphabetic';
}

function stressReason() {                            // por qué cree que necesitas un respiro, o '' si estás bien
  const worked = Date.now() - activeSince;
  if (worked > STRESS_WORK) return `Llevas ${Math.floor(worked / 60_000)} minutos sin parar.`;
  if (switches.filter((s) => Date.now() - s < 600_000).length > 30) return 'Te veo saltando de ventana en ventana.';
  if (new Date().getHours() >= 23) return 'Ya es tarde y seguimos trabajando.';
  return '';
}

async function offerCoffee() {
  lastCoffee = Date.now();
  const d = await api.data();
  if (!d.coffee) return askAbout('coffee');
  start('coffee', 60);
  choice('Cafecito', `¿Quieres un cafecito ${d.coffee}? Te lo preparo.`, '', [['Ahora no', () => {}], ['¡Sí, porfa!', () => {
    rest(5); start('coffee', (5 * 60_000) / TICK); heartUntil = pet.t + 50;
    say(`Aquí tienes tu café ${d.coffee}. ¡Disfrútalo!`, 5);
  }]]);
}

function eveningPlan() {
  api.data().then((d) => choice('Buen trabajo hoy', '¿Te propongo un plan para la noche con lo que te gusta?',
    'Una peli, un capítulo, un directo o algo distinto.', [['Ahora no', () => {}], ['Sí, propónme algo', () => suggestFun(d.facts.length > 0, true)]]));
}

async function care() {
  const now = Date.now();
  if ((await api.idle()) > 5 * 60) activeSince = now;   // hiciste una pausa
  if (pending && now - pending.at > 15 * 60_000) pending = null;   // si no lo miraste en 15 min, ya no importa
  const busy = quiet() || focusEnd || meditateUntil || now < relaxUntil || panelEl.classList.contains('on') || permEl.classList.contains('on');
  if (busy || pending) return;
  const worked = now - activeSince;
  if (new Date().getHours() >= 19 && worked > 2 * 60 * 60_000) {   // terminaste un buen día: te propone un plan
    const d = await api.data();
    if (!d.evening) { api.eveningDone(); hint(eveningPlan, '♥'); return; }
  }
  if (now - lastRelax > RELAX_EVERY && stressReason()) { lastRelax = now; hint(offerRelax, '☾'); }
  else if (now - lastCoffee > COFFEE_EVERY && worked > 60 * 60_000) { lastCoffee = now; hint(offerCoffee, '☕'); }
  else if (now - lastQuestion > ASK_EVERY) {
    const d = await api.data();
    const q = QUESTIONS.find(([k]) => !d.known.includes(k) && !d.asked.skip.includes(k));
    if (q && d.asked.n < 3) { lastQuestion = now; hint(() => askAbout(q[0]), '?'); }   // no más de 3 al día
  }
}
setInterval(() => { care().catch(() => {}); }, 30_000);
setInterval(() => { if (pending && !quiet()) pet.waveUntil = pet.t + 30; }, 8_000);   // te hace señas para que lo mires
