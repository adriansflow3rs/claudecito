// Textos en español, con su versión en inglés si tu Windows está en inglés.
let EN_LANG = !navigator.language.toLowerCase().startsWith('es');
/** El idioma de Ajustes: 'Español', 'English' o 'Automático' (el de tu Windows). */
export function setLang(v: string) {
  EN_LANG = v === 'English' || (v !== 'Español' && !navigator.language.toLowerCase().startsWith('es'));
}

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
  'Trepando como arañita': 'Climbing like a spider', 'Colgado de una ventana': 'Hanging off a window',
  'Jugando a las escondidas': 'Playing hide and seek', '¡Aquí estoy!': 'Here I am!',
  'Ajustes': 'Settings', 'Toca una opción para cambiarla': 'Click an option to change it', 'Listo': 'Done',
  'Cuánto se mueve': 'How much it moves', 'Trepar ventanas': 'Climb windows', 'Esconderse tras ventanas': 'Hide behind windows',
  'Sonidos': 'Sounds', 'Ropita': 'Outfit', 'Tema': 'Theme', 'Idioma / Language': 'Idioma / Language',
  'Normal': 'Normal', 'Poco': 'A little', 'Mucho': 'A lot', 'Sí': 'Yes', 'No': 'No', 'Automática': 'Automatic', 'Ninguna': 'None',
  'Gorrito': 'Santa hat', 'Lentes': 'Sunglasses', 'Audífonos': 'Headphones', 'Automático': 'Automatic', 'Claro': 'Light', 'Oscuro': 'Dark',
  'Español': 'Español', 'English': 'English',
  'Mareado': 'Dizzy', 'Disfrutando tus caricias': 'Enjoying your pets', 'Asustado': 'Startled',
  'Persiguiendo tu mouse': 'Chasing your mouse', 'Mirando una mariposa': 'Watching a butterfly', 'Jugando con su pelota': 'Playing with its ball',
  'Jugar con tu mouse': 'Play with your mouse',
  'Tomando cafecito': 'Having coffee', 'Cafecito': 'Coffee', '¡Sí, porfa!': 'Yes, please!',
  'Buen trabajo hoy': 'Great work today', 'Sí, propónme algo': 'Yes, suggest something',
  '¿Te propongo un plan para la noche con lo que te gusta?': 'Want me to suggest an evening plan with things you like?',
  'Una peli, un capítulo, un directo o algo distinto.': 'A movie, an episode, a stream or something different.',
  'Te veo saltando de ventana en ventana.': 'I see you jumping from window to window.', 'Ya es tarde y seguimos trabajando.': "It's late and we're still working.",
  'Sonrojado': 'Blushing', 'Feliz': 'Happy', 'Pensando con Claude': 'Thinking with Claude',
  '¿En qué íbamos?': 'Where were we?', 'Hablar': 'Talk', 'Sabe en qué estás trabajando': 'Knows what you are working on',
  'Escríbele a Claudecito': 'Write to Claudecito', 'Relajarme un rato': 'Relax for a bit', 'Enfoque de 25 min': '25-min focus',
  'Detener enfoque': 'Stop focus', 'Lo que sé de ti': 'What I know about you', 'Meditando contigo': 'Meditating with you',
  'Enfoque detenido.': 'Focus stopped.', '25 minutos de enfoque. ¡A darle!': '25 minutes of focus. Let\'s go!',
  '¡Enfoque listo! Descansa 5 minutos.': 'Focus done! Rest for 5 minutes.', 'Listo. ¿Más tranquilo? Seguimos cuando quieras.': 'Done. Calmer? We continue whenever you want.',
  'Un respiro': 'A breather', 'Hagamos una pausa. ¿Te propongo algo de lo que te gusta, ponemos música o meditamos 5 minutos?': 'Let\'s take a break. Should I suggest something you like, play music or meditate for 5 minutes?',
  'Algo que me guste': 'Something I like', 'Poner música': 'Play music', 'Meditar': 'Meditate', '¡A relajarnos juntos!': "Let's relax together!",
  'Respira conmigo… inhala… exhala…': 'Breathe with me… in… out…', '¿Una caminata corta? Te hará bien.': 'A short walk? It will do you good.',
  'Conociéndote': 'Getting to know you', '¡Ya me contaste todo!': 'You already told me everything!', '¡Va! Otro día me cuentas.': 'Okay! Tell me another day.',
  '¡Anotado! Ya te conozco un poquito más.': 'Noted! I know you a little better now.', 'Todavía nada. ¡Cuéntame de ti!': 'Nothing yet. Tell me about you!',
  'Olvidar todo': 'Forget everything', 'Pregúntame algo': 'Ask me something', 'Solo se guarda en esta PC': 'Only saved on this PC',
  'Listo, lo olvidé todo. Empezamos de cero.': 'Done, I forgot everything. Starting fresh.',
  '¿Cómo te gusta que te llame?': 'What should I call you?', 'Tu nombre o apodo': 'Your name or nickname',
  '¿Cómo te gusta el cafecito?': 'How do you like your coffee?', 'Por ejemplo: con leche y poquita azúcar': 'For example: with milk and a little sugar',
  '¿Qué música te gusta para trabajar?': 'What music do you like to work to?', 'Un género, un artista o una playlist': 'A genre, an artist or a playlist',
  '¿Qué serie te tiene enganchado ahora?': 'What show are you hooked on right now?', 'Una o varias, como quieras': 'One or several, as you like',
  '¿Qué streamers o youtubers sigues?': 'Which streamers or YouTubers do you follow?', 'Sus nombres, para saber qué te gusta ver': 'Their names, so I know what you like to watch',
  '¿Cuáles son tus películas favoritas?': 'What are your favorite movies?', 'Así te recomiendo cosas que te van a gustar': "So I can recommend things you'll like",
  '¿Y qué música te relaja?': 'And what music relaxes you?', 'La pondré cuando necesitemos un respiro': "I'll play it when we need a break",
  '¿Cuál es tu snack favorito?': "What's your favorite snack?", '¿Qué te gusta hacer en tus descansos?': 'What do you like to do on your breaks?',
  '¿A qué hora del día rindes más?': 'What time of day are you most productive?', '¿Qué te anima cuando estás cansado?': 'What cheers you up when you are tired?',
  '¿Qué sueño quieres cumplir con lo que creas?': 'What dream do you want to achieve with what you create?',
  '¡Buena elección! La tendré en cuenta.': "Good choice! I'll keep it in mind.", '¡Perfecto! La pondré cuando descansemos.': "Perfect! I'll play it when we rest.",
  'Lo vamos a lograr juntos.': "We'll make it together.",
  'Te llamas': 'Your name', 'Tu cafecito': 'Your coffee', 'Música para trabajar': 'Music to work to', 'Música que te relaja': 'Music that relaxes you',
  'Tus series': 'Your shows', 'Streamers y youtubers': 'Streamers and YouTubers', 'Tus películas': 'Your movies', 'Tu snack': 'Your snack',
  'En tus descansos': 'On your breaks', 'Rindes más': 'Most productive', 'Te anima': 'Cheers you up', 'Tu sueño': 'Your dream', 'Tus tareas': 'Your tasks', 'Plan de hoy': "Today's plan",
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
  [/^¿Quieres un cafecito (.*)\? Te lo preparo\.$/, "Want a coffee $1? I'll make it."], [/^Aquí tienes tu café (.*)\. ¡Disfrútalo!$/, 'Here is your coffee $1. Enjoy!'],
  [/^Llevas (\d+) minutos sin parar\.$/, "You've been going for $1 minutes straight."],
  [/^Claude está /, 'Claude is '], [/^¡Claude terminó! ✓/, 'Claude is done! ✓'], [/^Claude te necesita 👋/, 'Claude needs you 👋'],
  [/^Quiere /, 'It wants to '], [/^Poner (.+)$/, 'Play $1'], [/^¡Encantado, (.+)!$/, 'Nice to meet you, $1!'], [/^¡Mmm, (.+)! Qué rico\.$/, 'Mmm, $1! Yummy.'], [/^¡Anotado! Café (.+), como te gusta\.$/, 'Noted! Coffee $1, just how you like it.'], [/^¡Buenos días/, 'Good morning'], [/^¡Buenas tardes/, 'Good afternoon'], [/^¡Buenas noches/, 'Good evening'],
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
