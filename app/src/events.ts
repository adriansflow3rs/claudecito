// Avisos de Claude Code: los hooks escriben una línea JSON por evento en ~/.claudecito-events.jsonl
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export const EVENTS = path.join(os.homedir(), '.claudecito-events.jsonl');

export interface ClaudeEvent {
  e: string;          // busy, tool, perm, need, done, commit, tests_ok, tests_fail
  tool?: string;
  what?: string;      // "editando carrito.py"
  detail?: string;    // el comando, el archivo, la pregunta
  cwd?: string;
  t: number;
}

/** Lee solo lo nuevo que se agrega al archivo, como `tail -f`. */
export class EventTail {
  private pos: number;
  private rest = '';
  private timer?: NodeJS.Timeout;

  constructor(private file: string, private onEvent: (ev: ClaudeEvent) => void) {
    this.pos = fs.existsSync(file) ? fs.statSync(file).size : 0;   // lo viejo no se vuelve a avisar
  }

  start(everyMs = 400) {
    this.timer = setInterval(() => this.poll(), everyMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  poll() {
    let size: number;
    try {
      size = fs.statSync(this.file).size;
    } catch {
      return;                                     // todavía no hay avisos
    }
    if (size < this.pos) this.pos = 0;            // el archivo se recortó: empieza de nuevo
    if (size === this.pos) return;
    const fd = fs.openSync(this.file, 'r');
    const buf = Buffer.alloc(size - this.pos);
    fs.readSync(fd, buf, 0, buf.length, this.pos);
    fs.closeSync(fd);
    this.pos = size;
    const lines = (this.rest + buf.toString('utf8')).split('\n');
    this.rest = lines.pop() ?? '';                // una línea a medio escribir espera a la próxima vuelta
    for (const line of parseLines(lines.join('\n'))) this.onEvent(line);
  }
}

export function parseLines(text: string): ClaudeEvent[] {
  const out: ClaudeEvent[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const ev = JSON.parse(line);
      if (ev && typeof ev.e === 'string') out.push(ev);
    } catch {
      // línea rota: se ignora
    }
  }
  return out;
}
