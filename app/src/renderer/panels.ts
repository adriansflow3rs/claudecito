// Sus ventanitas: el menú del clic derecho y tu uso de Claude. Se abren sobre su cabeza, una a la vez.
import { T } from './words.js';

export interface Limit { name: string; pct: number; resets: string; spent: string }
export interface Detail { name: string; requests: number; sessions: number; tips: [number, string][]; top: string[] }
export interface Usage { limits: Limit[]; details: Detail[] }

export const SPARK = `<svg class="spark" width="16" height="16" viewBox="-8 -8 16 16">${[0, 45, 90, 135, 180, 225, 270, 315]
  .map((a) => `<line x1="0" y1="0" x2="0" y2="-7" stroke="#d97757" stroke-width="1.8" stroke-linecap="round" transform="rotate(${a})"/>`)
  .join('')}</svg>`;

/** Crea un elemento con clase y texto ya traducido. */
export function el(tag: string, cls = '', text = ''): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = T(text);
  return e;
}

export function header(title: string, sub = '', onClose?: () => void): HTMLElement {
  const h = el('header');
  h.innerHTML = SPARK;
  const box = el('div', 'heads');
  box.append(el('div', 'title', title));
  if (sub) box.append(el('div', 'sub', sub));
  h.append(box);
  if (onClose) {
    const x = el('button', 'x icon', '');
    x.setAttribute('aria-label', T('Cerrar'));
    x.addEventListener('click', onClose);
    h.append(x);
  }
  return h;
}

/** Cambia el tipo de panel sin cerrarlo si ya estaba abierto. */
export function setKind(panel: HTMLElement, kind: string) {
  panel.className = `panel hit ${kind}` + (panel.classList.contains('on') ? ' on' : '');
}

export type MenuItem = [icon: string, label: string, extra: string, action: () => void] | string | null;

export function menu(panel: HTMLElement, status: string, items: MenuItem[], close: () => void) {
  setKind(panel, 'menu');
  panel.replaceChildren(header('Claudecito', status));
  for (const it of items) {
    if (it === null || typeof it === 'string') {
      panel.append(el('div', 'sep'));
      if (it) panel.append(el('div', 'group', it));
      continue;
    }
    const [icon, label, extra, action] = it;
    const row = el('button', 'item');
    row.append(el('span', 'icon', icon), el('span', 'label', label));
    if (extra) row.append(el('span', 'extra', extra));
    row.addEventListener('click', () => { close(); action(); });
    panel.append(row);
  }
}

export function usageView(panel: HTMLElement, u: Usage | null, loading: boolean, close: () => void, refresh: () => void) {
  setKind(panel, 'usage');
  panel.replaceChildren(header('Tu uso de Claude', '', close));
  if (!u) {
    panel.append(el('p', 'note', loading ? 'Actualizando…' : 'Ahora no pude ver tu uso. Revisa que Claude Code tenga tu sesión abierta.'));
    return;
  }
  for (const l of u.limits) {
    const box = el('div', 'limit');
    const top = el('div', 'row');
    top.append(el('span', 'name'), el('span', 'pct'));
    top.firstChild!.textContent = l.name; top.lastChild!.textContent = `${l.pct}%`;
    const bar = el('div', 'bar'), fill = el('div', 'fill');
    fill.style.width = `${Math.min(100, l.pct)}%`;
    if (l.pct >= 80) fill.classList.add('hot');
    bar.append(fill);
    const meta = el('div', 'meta');
    meta.textContent = [l.spent, l.resets && `${T('se reinicia')} ${l.resets}`].filter(Boolean).join(' · ');
    box.append(top, bar, meta);
    panel.append(box);
  }
  if (u.details.length) {
    panel.append(el('div', 'sep'));
    const head = el('div', 'row spend');
    head.append(el('span', 'name', 'Qué está gastando tu uso'));
    const tabs = el('div', 'tabs');
    head.append(tabs);
    const body = el('div', 'spend-body');
    const show = (i: number) => {
      const d = u.details[i];
      [...tabs.children].forEach((b, k) => b.classList.toggle('on', k === i));
      body.replaceChildren(el('div', 'meta', `${d.requests} pedidos · ${d.sessions} sesiones · aproximado, solo en esta PC`));
      for (const [pct, text] of d.tips) {
        const tip = el('div', 'tip');
        tip.append(el('span', 'pct', `${pct}%`), el('span', '', text));
        body.append(tip);
      }
      for (const t of d.top) body.append(el('div', 'meta', t));
    };
    u.details.forEach((d, i) => {
      const b = el('button', '', d.name.includes('24') ? '24 h' : '7 días');
      b.addEventListener('click', () => show(i));
      tabs.append(b);
    });
    panel.append(head, body);
    show(0);
  }
  const foot = el('div', 'foot');
  if (loading) foot.append(el('span', 'note', 'Actualizando…'));
  const again = el('button', 'link', 'Actualizar');
  again.addEventListener('click', refresh);
  foot.append(again);
  panel.append(foot);
}
