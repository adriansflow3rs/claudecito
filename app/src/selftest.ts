// npm test: comprueba que los avisos de Claude Code se leen bien, aunque lleguen por partes.
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ClaudeEvent, EventTail, parseLines } from './events';

assert.deepStrictEqual(parseLines('{"e":"done","t":1}\nroto\n\n{"x":1}\n').map((e) => e.e), ['done']);

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'claudecito-')), 'events.jsonl');
fs.writeFileSync(file, '{"e":"old","t":0}\n');
const got: ClaudeEvent[] = [];
const tail = new EventTail(file, (ev) => got.push(ev));
tail.poll();
assert.strictEqual(got.length, 0, 'lo que ya estaba no se avisa');
fs.appendFileSync(file, '{"e":"perm","tool":"Bash","detail":"npm i","t":1}\n{"e":"do');
tail.poll();
assert.deepStrictEqual(got.map((e) => e.e), ['perm'], 'la línea a medias espera');
fs.appendFileSync(file, 'ne","t":2}\n');
tail.poll();
assert.deepStrictEqual(got.map((e) => e.e), ['perm', 'done']);
fs.writeFileSync(file, '{"e":"busy","t":3}\n');      // el archivo se recortó
tail.poll();
assert.strictEqual(got[got.length - 1].e, 'busy');
console.log('ok');
