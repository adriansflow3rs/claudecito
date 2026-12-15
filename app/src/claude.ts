// Lo que Claudecito sabe de tu trabajo (tus sesiones de Claude Code en esta PC) y cómo le pregunta a Claude.
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AI_DIR, claudeExe, Lang } from './usage';

export const PROJECTS = path.join(os.homedir(), '.claude', 'projects');
export interface Session { first: string; last: string; cwd: string }

const TAG = /<([\w-]+)[^>]*>[\s\S]*?<\/\1>/g;

/** Un mensaje tuyo sin etiquetas internas; vacío si no era algo que escribiste. */
export function clean(text: string): string {
  const t = text.replace(TAG, '').trim();
  if (!t || t.startsWith('<') || t.startsWith('[Request interrupted')) return '';
  return t.split(/\s+/).join(' ');
}

/** Primer mensaje (qué creamos) y último (qué hacemos) que escribiste en una sesión. */
export function sessionInfo(text: string): Session | null {
  let first = '', last = '', cwd = '';
  for (const line of text.split('\n')) {
    if (!line.includes('"type":"user"')) continue;
    let d: any;
    try { d = JSON.parse(line); } catch { continue; }
    if (d.isSidechain || d.isCompactSummary) continue;
    const c = d.message?.content;
    const blocks: string[] = typeof c === 'string' ? [c]
      : Array.isArray(c) ? c.filter((b) => b && b.type === 'text').map((b) => b.text || '') : [];
    for (const b of blocks) {
      const t = clean(b);
      if (!t) continue;
      first ||= t; last = t; cwd = d.cwd || cwd;
    }
  }
  return first ? { first, last, cwd } : null;
}

/** La sesión de Claude Code más reciente donde escribiste algo (no cuenta las charlas de Claudecito). */
export function latestSession(root = PROJECTS): Session | null {
  const files: [string, number][] = [];
  let dirs: string[] = [];
  try { dirs = fs.readdirSync(root); } catch { return null; }
  for (const d of dirs) {
    if (d.includes('claudecito-ai')) continue;
    let names: string[] = [];
    try { names = fs.readdirSync(path.join(root, d)); } catch { continue; }
    for (const n of names) {
      if (!n.endsWith('.jsonl')) continue;
      const f = path.join(root, d, n);
      try { files.push([f, fs.statSync(f).mtimeMs]); } catch { /* se borró mientras mirábamos */ }
    }
  }
  files.sort((a, b) => b[1] - a[1]);
  for (const [f] of files.slice(0, 5)) {
    try {
      const info = sessionInfo(fs.readFileSync(f, 'utf8'));
      if (info) return info;
    } catch { /* ilegible: la siguiente */ }
  }
  return null;
}

const short = (t: string, n: number) => (t.length <= n ? t : t.slice(0, n - 1) + '…');

const PERSONA = 'Eres Claudecito, la mascota de escritorio de Claude Code: un bichito naranja, tierno y muy productivo que ' +
  'acompaña al usuario mientras trabaja. Hablas en español, con calidez, energía y frases cortas. ' +
  'Nunca uses markdown, comillas ni emojis.\n\n';

export function context(s: Session | null, about = '', now = new Date()): string {
  const bits = [`Son las ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}.`];
  if (s) bits.push(`En Claude Code está creando: ${short(s.first, 200)}. Lo último que pidió: ${short(s.last, 200)}.`);
  if (about) bits.push(about);
  return bits.join(' ') + '\n\n';
}

const EN = (lang: Lang) => (lang === 'en' ? '\n\nAnswer in English, even though these instructions are in Spanish.' : '');

/** Una idea para tu pausa según tus gustos. */
export function funPrompt(s: Session | null, lang: Lang, about: string, evening = false): string {
  return PERSONA + context(s, about) + `Propón UNA actividad concreta y buena ${evening ? 'para su noche, después de trabajar' : 'para una pausa de 15 minutos en su trabajo'}, ` +
    'basada en sus gustos: un capítulo, un directo, música, un snack o salir a caminar. ' +
    'Si recomiendas algo nuevo, que sea real y conocido. Máximo 160 caracteres, cálido, sin comillas.' + EN(lang);
}

export type Turn = [who: 'tú' | 'yo', text: string];

export function planPrompt(plan: string, s: Session | null, lang: Lang): string {
  return PERSONA + context(s) + `El usuario te acaba de decir qué hará hoy: "${plan}". Responde SOLO con un JSON así: ` +
    '{"message": "frase motivadora muy corta (máximo 12 palabras) que mencione su plan", ' +
    '"tasks": ["2 a 4 tareas concretas, máximo 6 palabras cada una"]}' +
    (lang === 'en' ? '\n\nWrite the message and tasks in English.' : '');
}

export function chatPrompt(history: Turn[], q: string, s: Session | null, lang: Lang, about = ''): string {
  const talk = history.slice(-6).map(([w, t]) => `${w === 'tú' ? 'Usuario' : 'Tú'}: ${t}\n`).join('');
  return PERSONA + context(s, about) + (talk ? `Conversación hasta ahora:\n${talk}\n` : '') +
    `El usuario te escribe: ${q}\nResponde en 1 a 3 frases cortas (máximo 280 caracteres). ` +
    'Si pide ayuda técnica, da el paso concreto. Si no sabes algo de su proyecto, dilo sin inventar.' +
    (lang === 'en' ? '\n\nAnswer in English, even though these instructions are in Spanish.' : '');
}

/** Respuesta de Claude (modelo rápido) con tu propia sesión de Claude Code, o null si no se pudo. */
export function askClaude(prompt: string): Promise<string | null> {
  const exe = claudeExe();
  if (!exe) return Promise.resolve(null);
  fs.mkdirSync(AI_DIR, { recursive: true });
  return new Promise((resolve) => {
    execFile(exe, ['-p', prompt, '--model', 'haiku'], { cwd: AI_DIR, timeout: 90_000, windowsHide: true, maxBuffer: 1 << 20 },
      (err, stdout) => resolve(!err && stdout.trim() ? stdout.trim() : null));
  });
}
