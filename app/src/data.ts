// Lo que Claudecito guarda: el mismo archivo que la versión en Python, así no pierdes tus tareas ni lo que sabe de ti.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export const DATA = process.env.CLAUDECITO_DATA || path.join(os.homedir(), '.claudecito.json');   // en pruebas, otro archivo
export interface Data { tasks: string[]; day?: { date: string; plan: string }; profile?: Record<string, string>; [k: string]: unknown }

export function load(file = DATA): Data {
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { ...d, tasks: Array.isArray(d.tasks) ? d.tasks : [] };
  } catch {
    return { tasks: [] };
  }
}

/** Lee lo último guardado, aplica el cambio y escribe de una vez (sin pisar lo que no tocó). */
export function update(change: (d: Data) => void, file = DATA): Data {
  const d = load(file);
  change(d);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d, null, 1), 'utf8');
  fs.renameSync(tmp, file);
  return d;
}

/** Lo que sabe de ti, con la etiqueta que se muestra y que se le pasa a Claude. */
export const ABOUT: Record<string, string> = {
  name: 'Te llamas', coffee: 'Tu cafecito', music: 'Música para trabajar', relax_music: 'Música que te relaja',
  series: 'Tus series', creators: 'Streamers y youtubers', movies: 'Tus películas', snack: 'Tu snack',
  break: 'En tus descansos', best_time: 'Rindes más', motivation: 'Te anima', dream: 'Tu sueño',
};
export const facts = (d: Data): [string, string][] =>
  Object.entries(d.profile || {}).filter(([k, v]) => ABOUT[k] && v).map(([k, v]) => [ABOUT[k], v]);
export const musicTaste = (d: Data) => d.profile?.relax_music || d.profile?.music || '';

/** Lo que Claude debe saber de tu día y de ti, en una línea. */
export function aboutLine(d: Data, day: string): string {
  const bits: string[] = [];
  if (d.day?.date === day && d.day.plan) bits.push(`Su plan de hoy: ${d.day.plan}.`);
  if (d.tasks.length) bits.push(`Tareas pendientes: ${d.tasks.slice(0, 5).join('; ')}.`);
  const f = facts(d).map(([k, v]) => `${k.toLowerCase()}: ${v}`).join('; ');
  if (f) bits.push(`Lo que sabes de esta persona: ${f}.`);
  return bits.join(' ');
}

/** Cuántas preguntas te hizo hoy y cuáles dejaste para otro día (como en la versión en Python). */
export function askedToday(d: Data): { date: string; n: number; skip: string[] } {
  const a = d.asked as { date?: string; n?: number; skip?: string[] } | undefined;
  return a?.date === today() ? { date: a.date, n: a.n || 0, skip: Array.isArray(a.skip) ? a.skip : [] } : { date: today(), n: 0, skip: [] };
}

export const today = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** Saca el primer {...} de una respuesta de la IA. */
export function parseJson(text: string | null): any {
  const m = /\{[\s\S]*\}/.exec(text || '');
  try { return m ? JSON.parse(m[0]) : null; } catch { return null; }
}

/** Las tareas que propone la IA para tu plan (o tu plan tal cual si no respondió bien). */
export function planTasks(answer: any, plan: string): string[] {
  const got = Array.isArray(answer?.tasks) ? answer.tasks.map((t: unknown) => String(t).trim()).filter(Boolean) : [];
  return got.slice(0, 4).length ? got.slice(0, 4) : [plan];
}
