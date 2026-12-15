// Textos en español, con su versión en inglés si tu Windows está en inglés.
const EN_LANG = !navigator.language.toLowerCase().startsWith('es');

const EN: Record<string, string> = {
  'Claude te pide permiso': 'Claude needs your permission',
  'Apruébalo o recházalo en Claude Code.': 'Approve or deny it in Claude Code.',
  'Cerrar': 'Close', 'Ir a Claude Code': 'Go to Claude Code',
  '¡Commit! 🎉': 'Commit! 🎉', 'Tests en verde ✓': 'Tests are green ✓',
  'Tests en rojo. Lo sacamos juntos 💪': "Tests are red. We'll fix it together 💪",
  '¡Ay, me da cosquillas!': 'Hey, that tickles!', '¡Hola! Soy Claudecito': "Hi! I'm Claudecito",
  '¡Hola! Aquí estoy.': "Hi! I'm here.", 'Me alegra acompañarte.': 'Happy to keep you company.',
  'Vas muy bien. ¡Sigue así!': "You're doing great. Keep it up!", 'Hecho es mejor que perfecto.': 'Done is better than perfect.',
  'Tu uso de Claude': 'Your Claude usage', 'Cuidarte': 'Taking care of you', 'No molestar': 'Do not disturb',
  'Volver a molestar': 'Back to normal', 'Cerrar Claudecito': 'Close Claudecito', 'Ahora no': 'Not now',
  '¿Cuánto tiempo te dejo tranquilo?': 'How long should I leave you alone?',
  'Los permisos de Claude sí te los muestro.': "I'll still show you Claude's permission requests.",
  '¡Volví! Te hago compañía otra vez.': "I'm back! Keeping you company again.",
  'Actualizando…': 'Updating…', 'Actualizar': 'Refresh', 'se reinicia': 'resets', 'Qué está gastando tu uso': 'What is using up your usage',
  '7 días': '7 days', 'Ahora no pude ver tu uso. Revisa que Claude Code tenga tu sesión abierta.': "I couldn't see your usage. Check that Claude Code is signed in.",
  'Mirándote': 'Watching you', 'Paseando': 'Strolling', 'Sentadito': 'Sitting', 'Curioseando': 'Looking around',
  'Saludándote': 'Waving at you', 'Saltando de alegría': 'Jumping for joy', 'Dando vueltitas': 'Spinning', 'Asintiendo': 'Nodding',
  'Sonrojado': 'Blushing', 'Feliz': 'Happy', 'Pensando con Claude': 'Thinking with Claude',
  '¿En qué íbamos?': 'Where were we?', 'Hablar': 'Talk', 'Sabe en qué estás trabajando': 'Knows what you are working on',
  'Escríbele a Claudecito': 'Write to Claudecito', 'Tus tareas': 'Your tasks', 'Plan de hoy': "Today's plan",
  'Agrega una tarea': 'Add a task', 'Todo listo. Agrega una tarea abajo.': 'All done. Add a task below.',
  '¡Bien hecho!': 'Well done!', '¡Una menos!': 'One down!', '¡Eres una máquina!': 'You are a machine!',
  'Escribe tu respuesta': 'Type your answer', '¿En qué trabajaremos hoy?': 'What will we work on today?',
  '¿Qué tienes preparado para hoy?': 'What do you have planned for today?', '¡Va! Aquí estoy si me necesitas.': "Okay! I'm here if you need me.",
  '¡Me encanta ese plan! Vamos con todo.': "I love that plan! Let's go for it.", 'Enviar': 'Send', 'Pensando…': 'Thinking…',
  '¿Qué necesitas? Te recuerdo en qué íbamos, te ayudo con un error o te doy ánimos.': 'What do you need? I can remind you where we were, help with an error or cheer you on.',
  'Ahora no pude hablar con Claude. Revisemos mi conexión.': "I couldn't talk to Claude just now. Let's check my connection.",
  '¡Aquí estoy! Cuando trabajes con Claude Code, te recuerdo en qué íbamos.': "I'm here! When you work with Claude Code, I'll remind you where we were.",
};
const PATTERNS: [RegExp, string][] = [
  [/^Claude está /, 'Claude is '], [/^¡Claude terminó! ✓/, 'Claude is done! ✓'], [/^Claude te necesita 👋/, 'Claude needs you 👋'],
  [/^Quiere /, 'It wants to '], [/^¡Buenos días/, 'Good morning'], [/^¡Buenas tardes/, 'Good afternoon'], [/^¡Buenas noches/, 'Good evening'],
  [/^La última vez estábamos en: /, 'Last time we were on: '], [/^✓ 1 tarea en tu lista$/, '✓ 1 task on your list'], [/^✓ (\d+) tareas en tu lista$/, '✓ $1 tasks on your list'], [/^Estamos creando: /, "We're building: "], [/^Lo último: /, 'Last thing: '], [/^Shh… no te molesto por (.+)\.$/, "Shh… I won't bother you for $1."],
  [/^1 hora$/, '1 hour'], [/^(\d) horas$/, '$1 hours'], [/^(.+): llevas (\d+)% de tu uso de Claude\.$/, "$1: you've used $2% of your Claude usage."],
  [/^Guarda lo importante y deja lo pesado para después\.$/, 'Save what matters and leave heavy work for later.'],
  [/^(\d+) pedidos · (\d+) sesiones · aproximado, solo en esta PC$/, '$1 requests · $2 sessions · approximate, this PC only'], [/\bcorrer un comando\b/, 'run a command'], [/\babrir una página\b/, 'open a page'],
  [/\bbuscar en internet\b/, 'search the web'], [/\bpedir ayuda a otro agente\b/, 'ask another agent for help'],
  [/\bhacerte una pregunta\b/, 'ask you a question'], [/\bmostrarte su plan\b/, 'show you its plan'],
  [/\busar una herramienta\b/, 'use a tool'], [/\beditar\b/, 'edit'], [/\bescribir\b/, 'write'], [/\bleer\b/, 'read'], [/\busar\b/, 'use'],
  [/\bun archivo\b/, 'a file'],
  [/\bcorriendo los tests\b/, 'running the tests'], [/\bbuscando en el código\b/, 'searching the code'],
  [/\bbuscando en internet\b/, 'searching the web'], [/\busando la terminal\b/, 'using the terminal'],
  [/\bhaciendo un commit\b/, 'making a commit'], [/\bordenando sus pendientes\b/, 'organizing its to-dos'],
  [/\bpidiendo ayuda a otro agente\b/, 'asking another agent for help'], [/\bhaciéndote una pregunta\b/, 'asking you a question'],
  [/\bmostrándote su plan\b/, 'showing you its plan'], [/\busando una conexión\b/, 'using a connection'],
  [/\beditando\b/, 'editing'], [/\bleyendo\b/, 'reading'], [/\busando\b/, 'using'], [/\btrabajando\b/, 'working'],
];

/** El texto en el idioma de tu Windows. */
export function T(s: string): string {
  if (!EN_LANG) return s;
  return s.split('\n').map((line) => EN[line] ?? PATTERNS.reduce((acc, [re, rep]) => acc.replace(re, rep), line)).join('\n');
}

const ASKS: Record<string, string> = {
  Bash: 'correr un comando', PowerShell: 'correr un comando', Edit: 'editar {f}', MultiEdit: 'editar {f}', Write: 'escribir {f}',
  NotebookEdit: 'editar {f}', Read: 'leer {f}', WebFetch: 'abrir una página', WebSearch: 'buscar en internet',
  Task: 'pedir ayuda a otro agente', Agent: 'pedir ayuda a otro agente', AskUserQuestion: 'hacerte una pregunta',
  ExitPlanMode: 'mostrarte su plan',
};

/** Qué quiere hacer Claude, para la tarjeta de permiso: "correr un comando", "editar carrito.py". */
export function askWords(ev: { tool?: string; what?: string; detail?: string }): string {
  const isShell = ev.tool === 'Bash' || ev.tool === 'PowerShell';
  const f = !isShell ? (ev.detail || '').split(/[\\/]/).pop() : '';
  const ask = ASKS[ev.tool || ''];
  if (ask) return ask.replace('{f}', f || 'un archivo');
  return (ev.what || 'trabajando').replace('usando', 'usar').replace('trabajando', 'usar una herramienta');
}

export const doingWords = (doing: string) => doing;
