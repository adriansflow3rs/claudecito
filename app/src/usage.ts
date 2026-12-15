// Tu uso del plan, leído de `claude -p /usage` (no gasta tokens), ya en palabras simples.
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export type Lang = 'es' | 'en';
export interface Limit { name: string; pct: number; resets: string; spent: string }
export interface Detail { name: string; requests: number; sessions: number; tips: [number, string][]; top: string[] }
export interface Usage { limits: Limit[]; details: Detail[] }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['el domingo', 'el lunes', 'el martes', 'el miércoles', 'el jueves', 'el viernes', 'el sábado'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** 'Dec 15, 2:30am' -> 'hoy a las 2:30 a. m.' / 'today at 2:30 a.m.' (o mañana, el sábado, el 2 de ene). */
export function niceReset(raw: string, now: Date, lang: Lang): string {
  const m = /^(?:(\w{3}) (\d{1,2}),? )?(\d{1,2})(?::(\d\d))?\s*([ap])m$/i.exec(raw.trim());
  if (!m || (m[1] && !MONTHS.includes(cap(m[1])))) return raw;
  const [, mon, day, h, mi, ap] = m;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let when = today;
  if (mon) {
    when = new Date(now.getFullYear(), MONTHS.indexOf(cap(mon)), +day);
    if (when.getTime() < today.getTime() - 864e5) when = new Date(now.getFullYear() + 1, when.getMonth(), when.getDate());
  }
  const hour = `${+h}${mi ? ':' + mi : ''}`;
  const gap = Math.round((when.getTime() - today.getTime()) / 864e5);
  if (lang === 'en') {
    const d = gap === 0 ? 'today' : gap === 1 ? 'tomorrow' : gap > 1 && gap < 7 ? DAYS[when.getDay()] : `${MONTHS[when.getMonth()]} ${when.getDate()}`;
    return `${d} at ${hour} ${ap.toLowerCase() === 'a' ? 'a.m.' : 'p.m.'}`;
  }
  const d = gap === 0 ? 'hoy' : gap === 1 ? 'mañana' : gap > 1 && gap < 7 ? DIAS[when.getDay()] : `el ${when.getDate()} de ${MESES[when.getMonth()]}`;
  return `${d} ${+h === 1 ? 'a la' : 'a las'} ${hour} ${ap.toLowerCase() === 'a' ? 'a. m.' : 'p. m.'}`;
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1).toLowerCase();

/** Del texto de /usage: la sesión de 5 h y la semana. */
export function parseUsage(text: string, now: Date, lang: Lang): Limit[] {
  const es = lang === 'es', out: Limit[] = [];
  for (const m of text.matchAll(/^Current (session|week)(?: \(([^)]*)\))?: (\d+)% used.*?(?:resets (.+?))?(?: \(|$)/gm)) {
    const [line, kind, which = '', pct, resets] = m;
    const only = /^(.+) only$/.exec(which);
    const extra = !which || which === 'all models' ? '' : ` (${only ? (es ? `solo ${only[1]}` : `${only[1]} only`) : which})`;
    const name = kind === 'session' ? (es ? 'Sesión actual' : 'Current session') : (es ? 'Esta semana' : 'This week') + extra;
    const h = /(\d+)h(?: (\d+)m)? of (\d+)h/.exec(line), d = /day (\d+) of (\d+)/.exec(line);
    const spent = h ? `${h[1]} h${h[2] ? ` ${h[2]} min` : ''} ${es ? 'de' : 'of'} ${h[3]} h`
      : d ? (es ? `día ${d[1]} de ${d[2]}` : `day ${d[1]} of ${d[2]}`) : '';
    out.push({ name, pct: +pct, resets: resets ? niceReset(resets, now, lang) : '', spent });
  }
  return out;
}

const TIPS_ES: [RegExp, string][] = [
  [/^Start fresh when you switch tasks.*/, 'Conversaciones largas: empieza de cero al cambiar de tarea (/clear)'],
  [/^See what fills your context.*/, 'Mucho contexto cargado: mira qué lo llena (/context)'],
  [/^Turn off (.+) when you don't need it.*/, '$1 siempre encendido: apágalo si no lo usas'],
];

/** Lo que más gasta tu uso, en las últimas 24 h y 7 días. */
export function usageDetails(text: string, lang: Lang): Detail[] {
  const es = lang === 'es', out: Detail[] = [];
  for (const line of text.split('\n')) {
    const head = /^Last (24h|7d) · (\d+) requests? · (\d+) sessions?/.exec(line);
    if (head) {
      const name = head[1] === '24h' ? (es ? 'Últimas 24 h' : 'Last 24 h') : (es ? 'Últimos 7 días' : 'Last 7 days');
      out.push({ name, requests: +head[2], sessions: +head[3], tips: [], top: [] });
      continue;
    }
    if (!out.length || !line.startsWith(' ')) continue;
    const tip = /^\s+(\d+)%\s+(.+)$/.exec(line), top = /^\s+Top (skills|MCP servers): (.+)$/.exec(line);
    if (tip) {
      const rule = es ? TIPS_ES.find(([re]) => re.test(tip[2])) : undefined;
      out[out.length - 1].tips.push([+tip[1], rule ? tip[2].replace(rule[0], rule[1]) : tip[2].replace(' · run ', ' · ')]);
    } else if (top) {
      const label = top[1] === 'skills' ? (es ? 'Habilidades' : 'Skills') : (es ? 'Conexiones' : 'Connections');
      out[out.length - 1].top.push(`${label}: ${top[2]}`);
    }
  }
  return out;
}

/** El claude.exe: el del PATH, o el más nuevo que trae la app de escritorio de Claude. */
export function claudeExe(): string | null {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    for (const name of ['claude.exe', 'claude.cmd', 'claude']) {
      const f = path.join(dir, name);
      if (dir && fs.existsSync(f)) return f;
    }
  }
  const root = path.join(process.env.LOCALAPPDATA || '', 'Claude-Data');
  const hits: string[] = [];
  const walk = (dir: string, depth: number) => {                  // Claude-Data/*/claude-code/*/*/claude.exe
    let names: string[] = [];
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const n of names) {
      const f = path.join(dir, n);
      if (depth === 0) { if (n === 'claude.exe') hits.push(f); }
      else if (depth !== 3 || n === 'claude-code') walk(f, depth - 1);
    }
  };
  walk(root, 4);
  return hits.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || null;
}

export const AI_DIR = path.join(os.homedir(), '.claudecito-ai');   // carpeta aparte para no mezclarse con tus proyectos

export function fetchUsage(lang: Lang): Promise<Usage | null> {
  const exe = claudeExe();
  if (!exe) return Promise.resolve(null);
  fs.mkdirSync(AI_DIR, { recursive: true });
  return new Promise((resolve) => {
    execFile(exe, ['-p', '/usage', '--output-format', 'json'], { cwd: AI_DIR, timeout: 60_000, windowsHide: true, shell: exe.endsWith('.cmd') },
      (err, stdout) => {
        try {
          const text: string = JSON.parse(stdout).result || '';
          const limits = parseUsage(text, new Date(), lang);
          resolve(limits.length ? { limits, details: usageDetails(text, lang) } : null);
        } catch {
          resolve(null);
        }
      });
  });
}
