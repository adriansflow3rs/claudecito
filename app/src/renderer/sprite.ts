// La mascota de Claude Code en pixeles, igual que en la versión de Python. Cada letra es un color de PAL.
export const S = 4;           // tamaño de cada pixel en pantalla
export const COLS = 18;
export const PAL: Record<string, string> = {
  '#': '#d77757', h: '#eb9a7d', d: '#b45a3f', K: '#1f1a17', p: '#f29aa0',
};
const BODY = [
  '...hhhhhhhhhhh#...',
  '...h##########d...',
  '...h#K######K#d...',
  '...h#K######K#d...',
  '.hh#############d.',
  '.##############dd.',
  '...###########d...',
  '...dddddddddddd...',
];
const LEGS: Record<string, string[]> = {
  stand: ['....d.d....d.d....', '....d.d....d.d....'],
  stepA: ['....d.d....d.d....', '......d......d....'],
  stepB: ['....d.d....d.d....', '....d......d......'],
  dangle: ['....d.d....d.d....', '...d...d..d...d...'],
};
const EYES = [5, 12];

export interface Look {
  state: string; t: number; dir: number; dragging: boolean; falling: boolean;
  blink: boolean; moving: boolean; squash: boolean; waving: boolean; look: number;
}

export function petRows(o: Look): string[] {
  const rows = BODY.map((r) => [...r]);
  const { state: st, t } = o;
  for (const e of EYES) rows[2][e] = rows[3][e] = '#';  // borra los ojos y los pone según el ánimo
  if (o.blink || st === 'meditate' || st === 'sit' && Math.floor(t / 40) % 4 === 3) {
    for (const e of EYES) rows[3][e] = 'K';             // ojitos cerrados
  } else if (st === 'dizzy') {                        // ojitos que dan vueltas
    EYES.forEach((e, i) => {
      const k = (Math.floor(t / 4) + i * 2) % 4;
      rows[2 + (k > 1 ? 1 : 0)][e + (k === 0 || k === 3 ? -1 : 1) * (k % 2)] = 'K';
      rows[2 + (k === 1 || k === 2 ? 1 : 0)][e] = 'K';
    });
  } else if (['happy', 'jump', 'shy', 'pet'].includes(st) || o.dragging) {
    for (const e of EYES) rows[2][e] = rows[3][e - 1] = rows[3][e + 1] = 'K';   // ^ ^
  } else if (o.falling || st === 'startle') {
    for (const e of EYES) rows[1][e] = rows[2][e] = rows[3][e] = 'K';           // ¡sorpresa!
    rows[5][8] = rows[5][9] = 'K';
  } else {
    for (const e of EYES) rows[2][e + o.look] = rows[3][e + o.look] = 'K';
  }

  const arm = (cols: number[], ys: number[]) => {
    for (const y of [4, 5]) for (const x of cols) rows[y][x] = '.';
    for (const y of ys) for (const x of cols) rows[y][x] = '#';
  };
  const L = [1, 2], R = [15, 16], up = Math.floor(t / 4) % 2;
  if (o.waving || st === 'wave') arm(R, up ? [0, 1] : [2, 3]);    // saluda con su manita
  if (st === 'coffee' && Math.floor(t / 12) % 3 === 0) arm(R, [2, 3]);   // sorbito
  if (st === 'pet') rows[4][4] = rows[4][13] = 'p';    // sonrojado y feliz con tus caricias
  if (st === 'shy') { rows[4][4] = rows[4][13] = 'p'; arm(L, [5, 6]); arm(R, [5, 6]); }
  else if (st === 'jump') { arm(L, [1, 2]); arm(R, [1, 2]); }
  else if (st === 'climb') { const a = Math.floor(t / 3) % 2; arm(L, a ? [1, 2] : [4, 5]); arm(R, a ? [4, 5] : [1, 2]); }   // trepa con los bracitos
  else if (st === 'cling') { arm(o.dir > 0 ? L : R, [1, 2]); arm(o.dir > 0 ? R : L, [4, 5]); }   // se agarra de la pared
  else if (o.falling) { const a = Math.floor(t / 2) % 2; arm(L, a ? [0, 1] : [1, 2]); arm(R, a ? [1, 2] : [0, 1]); }

  const legs = o.dragging || o.falling ? LEGS.dangle
    : o.moving ? LEGS[Math.floor(t / 3) % 2 ? 'stepA' : 'stepB'] : LEGS.stand;
  const out = rows.map((r) => r.join(''));
  if (st !== 'sit' && st !== 'meditate') out.push(...legs);   // sentadito: sin patitas
  if (o.squash) out.splice(1, 1);                     // aplastadito al aterrizar
  return out;
}

/** Ropita, en pixeles contados desde la primera fila del cuerpo (las negativas quedan sobre su cabeza). */
export function outfitPixels(o: string): [number, number, string][] {
  const px: [number, number, string][] = [];
  const ink = '#2b2f38', fill = (xs: number[], y: number, c: string) => xs.forEach((x) => px.push([x, y, c]));
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  if (o === 'Gorrito') {                              // gorrito navideño que se dobla hacia un lado
    [[11, 13], [8, 13], [5, 12]].forEach(([a, b], i) => range(a, b).forEach((x) => px.push([x, i - 4, x > a ? '#d9363e' : '#b02a31'])));
    fill(range(3, 14), -1, '#ece6da');
    px.push([14, -5, '#ece6da'], [15, -5, '#ece6da'], [14, -4, '#ece6da']);   // pompón
  } else if (o === 'Audífonos') {
    fill(range(4, 13), -1, ink); px.push([3, 0, ink], [14, 0, ink]);
    for (const y of [1, 2, 3]) px.push([2, y, ink], [15, y, ink]);
    px.push([2, 2, '#d97757'], [15, 2, '#d97757']);
  } else if (o === 'Lentes') {
    for (const y of [2, 3]) fill([4, 5, 6, 11, 12, 13], y, '#1f1a17');
    fill([7, 8, 9, 10], 2, '#1f1a17');
    px.push([5, 2, '#6b7280'], [12, 2, '#6b7280']); // brillito
  }
  return px;
}
