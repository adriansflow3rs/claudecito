// npm test: comprueba que los avisos de Claude Code se leen bien, aunque lleguen por partes.
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ClaudeEvent, EventTail, parseLines } from './events';
import { niceReset, parseUsage, usageDetails } from './usage';
import { chatPrompt, clean, latestSession, sessionInfo } from './claude';
import { parseSnap, watchWindows } from './windows';
import { askedToday, aboutLine, facts, load, musicTaste, parseJson, planTasks, today, update } from './data';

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
// el uso: mismos casos que la versión en Python
const sample = 'Current session: 61% used · 3h 41m of 5h · resets Dec 15, 2:30am (America/Bogota)\n' +
  'Current week (all models): 9% used · day 1 of 7 · resets Dec 21, 4pm (America/Bogota)\n' +
  'Current week (Sonnet only): 88% used · resets Dec 21, 4pm\nLast 24h · 150 requests';
const t1 = new Date(2026, 11, 15, 1, 0);                    // martes
assert.deepStrictEqual(parseUsage(sample, t1, 'es').map((u) => [u.name, u.pct, u.resets, u.spent]), [
  ['Sesión actual', 61, 'hoy a las 2:30 a. m.', '3 h 41 min de 5 h'], ['Esta semana', 9, 'el lunes a las 4 p. m.', 'día 1 de 7'],
  ['Esta semana (solo Sonnet)', 88, 'el lunes a las 4 p. m.', '']]);
assert.deepStrictEqual(parseUsage(sample, t1, 'en').map((u) => [u.name, u.resets, u.spent]), [
  ['Current session', 'today at 2:30 a.m.', '3 h 41 min of 5 h'], ['This week', 'Monday at 4 p.m.', 'day 1 of 7'],
  ['This week (Sonnet only)', 'Monday at 4 p.m.', '']]);
const det = usageDetails('Last 24h · 242 requests · 9 sessions\n  90%  Start fresh when you switch tasks · run /clear\n' +
  "  24%  Turn off ccd_turn when you don't need it\n  5%  Algo nuevo · run /x\n  Top skills: /update-config 8%\n" +
  'Last 7d · 457 requests · 13 sessions\n  Top MCP servers: Claude Browser 16%', 'es');
assert.ok(det[0].requests === 242 && det[0].sessions === 9 && det[1].name === 'Últimos 7 días');
assert.deepStrictEqual(det[0].tips, [[90, 'Conversaciones largas: empieza de cero al cambiar de tarea (/clear)'],
  [24, 'ccd_turn siempre encendido: apágalo si no lo usas'], [5, 'Algo nuevo · /x']]);
assert.deepStrictEqual([det[0].top, det[1].top], [['Habilidades: /update-config 8%'], ['Conexiones: Claude Browser 16%']]);
assert.strictEqual(niceReset('Dec 16, 1pm', t1, 'es'), 'mañana a la 1 p. m.');
assert.strictEqual(niceReset('Jan 2, 9am', t1, 'es'), 'el 2 de ene a las 9 a. m.');
assert.strictEqual(niceReset('3:15pm', t1, 'es'), 'hoy a las 3:15 p. m.');
assert.strictEqual(niceReset('raro', t1, 'es'), 'raro');
assert.deepStrictEqual(parseUsage('nada', t1, 'es'), []);
// tus sesiones de Claude Code
assert.strictEqual(clean('  <command-name>/x</command-name>  hola   mundo '), 'hola mundo');
assert.strictEqual(clean('[Request interrupted by user]'), '');
const ses = [
  JSON.stringify({ type: 'user', cwd: 'C:/x/tienda', message: { content: 'Crea una tienda' } }),
  JSON.stringify({ type: 'assistant', message: { content: 'ok' } }),
  JSON.stringify({ type: 'user', isSidechain: true, message: { content: 'de otro agente' } }),
  JSON.stringify({ type: 'user', cwd: 'C:/x/tienda', message: { content: [{ type: 'tool_result' }, { type: 'text', text: 'agrega el carrito' }] } }),
].join('\n').replace(/"type":"user"/g, '"type":"user"');
assert.deepStrictEqual(sessionInfo(ses), { first: 'Crea una tienda', last: 'agrega el carrito', cwd: 'C:/x/tienda' });
assert.strictEqual(sessionInfo('{"type":"assistant"}'), null);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'claudecito-p-'));
fs.mkdirSync(path.join(root, 'C--x-tienda')); fs.mkdirSync(path.join(root, 'C--Users-claudecito-ai'));
fs.writeFileSync(path.join(root, 'C--x-tienda', 'a.jsonl'), ses);
fs.writeFileSync(path.join(root, 'C--Users-claudecito-ai', 'b.jsonl'), JSON.stringify({ type: 'user', message: { content: 'charla de Claudecito' } }));
assert.strictEqual(latestSession(root)?.first, 'Crea una tienda', 'ignora las charlas de Claudecito');
const pr = chatPrompt([['tú', 'hola'], ['yo', '¡Hola!']], '¿en qué íbamos?', { first: 'Crea una tienda', last: 'carrito', cwd: '' }, 'en');
assert.ok(pr.includes('Usuario: hola') && pr.includes('Crea una tienda') && pr.endsWith('instructions are in Spanish.'));
// tus datos: se guardan sin pisar lo que la versión en Python ya sabía
const dfile = path.join(root, 'data.json');
fs.writeFileSync(dfile, JSON.stringify({ tasks: ['a'], profile: { name: 'Ana' }, theme: 'dark' }));
update((d) => d.tasks.push('b'), dfile);
assert.deepStrictEqual(load(dfile), { tasks: ['a', 'b'], profile: { name: 'Ana' }, theme: 'dark' });
assert.deepStrictEqual(load(path.join(root, 'no-existe.json')), { tasks: [] });
assert.strictEqual(today(new Date(2026, 0, 5)), '2026-01-05');
assert.deepStrictEqual(parseJson('claro: {"message": "¡Va!", "tasks": ["x"]} listo'), { message: '¡Va!', tasks: ['x'] });
assert.strictEqual(parseJson('sin json'), null);
assert.deepStrictEqual(planTasks({ tasks: [' uno ', '', 'dos', 'tres', 'cuatro', 'cinco'] }, 'p'), ['uno', 'dos', 'tres', 'cuatro']);
assert.deepStrictEqual(planTasks(null, 'mi plan'), ['mi plan']);
// lo que sabe de ti
const me = { tasks: ['x'], day: { date: '2026-01-05', plan: 'tienda' }, profile: { name: 'Ana', music: 'jazz', raro: 'no' } };
assert.deepStrictEqual(facts(me), [['Te llamas', 'Ana'], ['Música para trabajar', 'jazz']], 'solo claves conocidas');
assert.strictEqual(musicTaste(me), 'jazz');
const line = aboutLine(me, '2026-01-05');
assert.ok(line.includes('Su plan de hoy: tienda') && line.includes('te llamas: Ana') && line.includes('Tareas pendientes: x'));
assert.ok(!aboutLine(me, '2026-01-06').includes('plan'), 'el plan de ayer no cuenta');
// preguntas de hoy: se reinician cada día
assert.deepStrictEqual(askedToday({ tasks: [], asked: { date: today(), n: 2, skip: ['coffee'] } }), { date: today(), n: 2, skip: ['coffee'] });
assert.deepStrictEqual(askedToday({ tasks: [], asked: { date: '2020-01-01', n: 3, skip: ['x'] } }), { date: today(), n: 0, skip: [] });
// tus ventanas
assert.deepStrictEqual(parseSnap('1|42|7,10,20,410,320;8,0,0,500,300;\r'),
  { full: true, fg: 42, wins: [{ id: 7, x: 10, y: 20, width: 400, height: 300 }, { id: 8, x: 0, y: 0, width: 500, height: 300 }] });
assert.deepStrictEqual(parseSnap('0|0|'), { full: false, fg: 0, wins: [] });
assert.strictEqual(parseSnap('Add-Type: error'), null);
// y de verdad: el PowerShell compila y cuenta lo que hay en pantalla
const watcher = watchWindows((snap) => {
  watcher.kill(); clearTimeout(giveUp);
  assert.ok(Array.isArray(snap.wins) && snap.fg > 0, 've la ventana activa');
  console.log('ventanas que ve:', snap.wins.length, '| pantalla completa:', snap.full);
  console.log('ok');
});
const giveUp = setTimeout(() => { watcher.kill(); console.error('el PowerShell de ventanas no respondió'); process.exit(1); }, 30_000);
