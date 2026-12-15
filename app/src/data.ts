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
