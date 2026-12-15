"""Claudecito: mascota de escritorio productiva.
Abrir:  pythonw claudecito.pyw      Autoprueba:  python claudecito.pyw --test
Clic = recordatorio · Arrastrar = lanzarlo · Clic derecho = menú
"""
import ctypes, datetime, glob, math, urllib.parse, json, os, queue, random, re, shutil, subprocess, sys, threading, time
import tkinter as tk

DATA = os.path.expanduser('~/.claudecito.json')
PROJECTS = os.path.expanduser('~/.claude/projects')
EVENTS = os.path.expanduser('~/.claudecito-events.jsonl')   # avisos de Claude Code (hooks)
TEST_CMD = re.compile(r'\b(pytest|unittest|jest|vitest|mocha|(npm|pnpm|yarn|bun) (run )?test|go test|cargo test|dotnet test|mvn test|gradle test|--test)\b')


def tool_words(tool, inp):
    """Lo que hace Claude, en palabras simples: ('editando carrito.js', detalle)."""
    path = str(inp.get('file_path') or inp.get('notebook_path') or '')
    f, cmd = os.path.basename(path), str(inp.get('command', ''))
    if tool in ('Edit', 'MultiEdit', 'Write', 'NotebookEdit'):
        return f'editando {f}' if f else 'editando un archivo', path
    if tool == 'Read':
        return f'leyendo {f}' if f else 'leyendo un archivo', path
    if tool in ('Bash', 'PowerShell'):
        return ('corriendo los tests' if TEST_CMD.search(cmd) else 'haciendo un commit' if re.search(r'\bgit commit\b', cmd)
                else 'usando la terminal'), cmd
    if tool in ('Grep', 'Glob'):
        return 'buscando en el código', str(inp.get('pattern', ''))
    if tool in ('WebFetch', 'WebSearch'):
        return 'buscando en internet', str(inp.get('url') or inp.get('query') or '')
    if tool in ('Task', 'Agent'):
        return 'pidiendo ayuda a otro agente', str(inp.get('description', ''))
    if tool == 'TodoWrite':
        return 'ordenando sus pendientes', ''
    if tool == 'AskUserQuestion':
        qs = inp.get('questions') or [{}]
        return 'haciéndote una pregunta', str(qs[0].get('question', '')) if isinstance(qs[0], dict) else ''
    if tool == 'ExitPlanMode':
        return 'mostrándote su plan', ''
    if tool.startswith('mcp__'):
        name = tool.split('__')[1]
        return 'usando ' + ('una conexión' if re.fullmatch(r'[0-9a-f-]{20,}', name) else name.replace('plugin_', '')), ''
    return 'trabajando', ''


def hook_event(p):
    """JSON de un hook de Claude Code -> evento corto para Claudecito (o None si no importa)."""
    name, cmd = p.get('hook_event_name', ''), str((p.get('tool_input') or {}).get('command', ''))
    if name == 'UserPromptSubmit':
        e = 'busy'
    elif name == 'Stop':
        e = 'done'
    elif name == 'Notification':
        e = 'need'
    elif name in ('PreToolUse', 'PermissionRequest'):
        what, detail = tool_words(p.get('tool_name', ''), p.get('tool_input') or {})
        return {'e': 'tool' if name == 'PreToolUse' else 'perm', 'tool': p.get('tool_name', ''), 'what': what,
                'detail': detail[:400], 'cwd': p.get('cwd', ''), 't': time.time()}
    elif name in ('PostToolUse', 'PostToolUseFailure') and p.get('tool_name') == 'Bash':
        ok = name == 'PostToolUse'
        if re.search(r'\bgit commit\b', cmd):
            e = 'commit' if ok else None
        elif TEST_CMD.search(cmd):
            e = 'tests_ok' if ok else 'tests_fail'
        else:
            e = None
    else:
        e = None
    return e and {'e': e, 'cwd': p.get('cwd', ''), 't': time.time()}


SETTINGS = os.path.expanduser('~/.claude/settings.json')
PIDFILE = os.path.expanduser('~/.claudecito.pid')
HOOKS = {'UserPromptSubmit': None, 'Stop': None, 'Notification': None, 'PostToolUse': 'Bash', 'PostToolUseFailure': 'Bash',
         'PreToolUse': None, 'PermissionRequest': None}   # solo miran: nunca aprueban ni rechazan nada
ASKS = {'Bash': 'correr un comando', 'PowerShell': 'correr un comando', 'Edit': 'editar {f}', 'MultiEdit': 'editar {f}',
        'Write': 'escribir {f}', 'NotebookEdit': 'editar {f}', 'Read': 'leer {f}', 'WebFetch': 'abrir una página',
        'WebSearch': 'buscar en internet', 'AskUserQuestion': 'hacerte una pregunta', 'ExitPlanMode': 'mostrarte su plan', 'Task': 'pedir ayuda a otro agente', 'Agent': 'pedir ayuda a otro agente'}


def short_path(path):
    """Ruta sin espacios (8.3) para que el comando funcione igual en bash, cmd y PowerShell."""
    buf = ctypes.create_unicode_buffer(1024)
    n = ctypes.windll.kernel32.GetShortPathNameW(path, buf, 1024)
    return (buf.value if 0 < n < 1024 else path).replace('\\', '/')


FROZEN = getattr(sys, 'frozen', False)                    # True cuando corre como Claudecito.exe

def pet_cmd():
    """(programa, script) para abrir a Claudecito. Como .exe no hay script: el programa es él mismo."""
    if FROZEN:
        return sys.executable, None
    pyw = os.path.join(os.path.dirname(sys.executable), 'pythonw.exe')
    return pyw if os.path.exists(pyw) else sys.executable, os.path.abspath(__file__)

def pet_args():
    exe, me = pet_cmd()
    return [exe] + ([me] if me else [])

def hook_cmd():
    """El comando que Claude Code corre en cada aviso. Carpeta en formato corto (sin espacios), pero el nombre del
    archivo tal cual: así se reconoce como de Claudecito al quitarlo."""
    exe, me = pet_cmd()
    if FROZEN:
        return f'{short_path(os.path.dirname(exe))}/{os.path.basename(exe)} --hook'
    return f'{short_path(exe)} {short_path(os.path.dirname(me))}/claudecito.pyw --hook'

def installed_here():
    """¿Claude Code ya le avisa a este mismo Claudecito? (si no, es la primera vez que lo abres)"""
    try:
        return hook_cmd().lower() in open(SETTINGS, encoding='utf-8').read().lower()
    except OSError:
        return False


def with_hooks(settings, cmd):
    """Quita los avisos viejos de Claudecito y, si cmd, pone los nuevos. No toca los de otras apps."""
    hooks = settings.setdefault('hooks', {})
    for ev in list(hooks):
        groups = []
        for g in hooks[ev]:
            mine = [h for h in g.get('hooks', []) if 'claudecito' in str(h.get('command', '')).lower()]
            if not mine:
                groups.append(g)
            elif len(mine) < len(g['hooks']):
                groups.append({**g, 'hooks': [h for h in g['hooks'] if h not in mine]})
        if groups:
            hooks[ev] = groups
        else:
            del hooks[ev]
    for ev, matcher in (HOOKS.items() if cmd else ()):
        g = {'hooks': [{'type': 'command', 'command': cmd, 'async': True, 'timeout': 10}]}
        if matcher:
            g['matcher'] = matcher
        hooks.setdefault(ev, []).append(g)
    if not hooks:
        del settings['hooks']
    return settings


def set_hooks(on):
    settings = {}
    if os.path.exists(SETTINGS):
        with open(SETTINGS, encoding='utf-8') as f:
            settings = json.load(f)                         # si está roto, mejor fallar que borrarlo
        if not os.path.exists(SETTINGS + '.bak-claudecito'):
            shutil.copy(SETTINGS, SETTINGS + '.bak-claudecito')
    with_hooks(settings, hook_cmd() if on else None)
    os.makedirs(os.path.dirname(SETTINGS), exist_ok=True)
    with open(SETTINGS + '.tmp', 'w', encoding='utf-8') as f:
        json.dump(settings, f, indent=2, ensure_ascii=False)
    os.replace(SETTINGS + '.tmp', SETTINGS)


def stop_running_pet():
    try:
        pid = int(open(PIDFILE).read())
        out = subprocess.run(['tasklist', '/FI', f'PID eq {pid}', '/NH'], capture_output=True, text=True).stdout.lower()
        if 'python' in out or 'claudecito' in out:          # solo si ese número sigue siendo Claudecito
            subprocess.run(['taskkill', '/PID', str(pid), '/F'], capture_output=True)
        os.remove(PIDFILE)
    except (OSError, ValueError):
        pass


def install(on=True):
    """Instala o quita a Claudecito. Devuelve (título, [(ok, línea)], nota) para mostrarlo bonito."""
    stop_running_pet()
    lines = []
    try:
        set_hooks(on)
        lines.append((True, 'Te avisa cuando Claude termina o te necesita' if on else 'Ya no recibe avisos de Claude Code'))
    except (ValueError, OSError):
        lines.append((False, 'No pude conectar los avisos de Claude Code. Claudecito funciona igual.'))
    args = pet_args()
    if on:
        with open(STARTUP, 'w', encoding='utf-8') as f:
            f.write('@start "" ' + ' '.join(f'"{a}"' for a in args) + '\n')
        lines.append((True, 'Aparecerá al encender la PC'))
        subprocess.Popen(args, cwd=os.path.dirname(args[-1]))
        return 'Claudecito ya está contigo', lines, 'Abre una sesión nueva de Claude Code para que te acompañe.'
    if os.path.exists(STARTUP):
        os.remove(STARTUP)
    for f in (EVENTS, EVENTS + '.tmp'):
        if os.path.exists(f):
            os.remove(f)
    lines.append((True, 'Ya no aparecerá al encender la PC'))
    return 'Claudecito se despidió', lines, 'Lo que aprendió de ti queda guardado por si vuelves.'


def install_window(on=True):
    """El instalador con la cara de la app de Claude, en vez de una consola."""
    LANG['v'] = ui_language()
    title, lines, note = install(on)
    if sys.stdout is not None:                                  # desde una consola: texto simple
        print(title + '\n' + '\n'.join(('  ✓ ' if ok else '  ✗ ') + t for ok, t in lines) + '\n' + note)
        return
    root = tk.Tk()
    set_fonts(root)
    apply_theme('dark' if system_dark() else 'light')
    root.title('Claudecito'); root.configure(bg=SURFACE); root.resizable(False, False)
    icon = tk.PhotoImage(width=40, height=40)                  # Claudecito en la barra de título, no la plumita
    for y, row in enumerate(BODY + LEGS['stand']):
        for x, ch in enumerate(row):
            if ch in PAL:
                icon.put(PAL[ch], to=(2 + x * 2, 10 + y * 2, 4 + x * 2, 12 + y * 2))
    root.iconphoto(True, icon)
    spark_header(root, title)
    for ok, text in lines:
        row = tk.Frame(root, bg=SURFACE); row.pack(fill='x', padx=18, pady=(6, 0))
        tk.Label(row, text='\uE73E' if ok else '\uE7BA', bg=SURFACE, fg=INK if ok else CLAY, font=(ICONS, 10)).pack(side='left', anchor='n', pady=2)
        tk.Label(row, text=text, bg=SURFACE, fg=INK, font=(SANS, 10), wraplength=300, justify='left').pack(side='left', padx=(10, 0))
    tk.Label(root, text=note, bg=SURFACE, fg=SOFT, font=(SANS, 9), wraplength=320, justify='left').pack(anchor='w', padx=18, pady=(14, 0))
    row = tk.Frame(root, bg=SURFACE); row.pack(fill='x', padx=16, pady=16)
    pill(row, 'Listo', root.destroy, 'primary').pack(side='right')
    tk.Frame(root, bg=SURFACE, width=360).pack()
    root.bind('<Return>', lambda _: root.destroy()); root.bind('<Escape>', lambda _: root.destroy())
    root.update_idletasks()
    root.geometry(f'+{(root.winfo_screenwidth() - root.winfo_reqwidth()) // 2}+{(root.winfo_screenheight() - root.winfo_reqheight()) // 3}')
    root.attributes('-topmost', True); root.focus_force()
    try:                                                        # barra de título oscura en modo oscuro (Windows 11)
        ctypes.windll.dwmapi.DwmSetWindowAttribute(user32.GetParent(root.winfo_id()), 20,
                                                   ctypes.byref(ctypes.c_int(int(SURFACE != '#ffffff'))), 4)
    except (AttributeError, OSError):
        pass
    root.mainloop()


def run_hook():
    """Lo llama Claude Code (hooks): anota el evento y sale enseguida."""
    try:
        ev = hook_event(json.loads(sys.stdin.buffer.read() or b'{}'))
        if ev:
            with open(EVENTS, 'a', encoding='utf-8') as f:
                f.write(json.dumps(ev) + '\n')
    except (ValueError, OSError, AttributeError):
        pass                                                # nunca molestar a Claude Code
STARTUP = os.path.join(os.environ.get('APPDATA', ''), r'Microsoft\Windows\Start Menu\Programs\Startup\Claudecito.bat')
DISTRACT = ('youtube', 'netflix', 'tiktok', 'instagram', 'facebook', 'twitch', 'twitter', 'reddit', 'prime video', 'disney+')
REMIND_EVERY = 30 * 60     # recordatorio (te lo guarda hasta que lo mires)
IDLE_SLEEP = 10 * 60       # se duerme si no tocas la pc
DISTRACT_NUDGE = 5 * 60    # te avisa tras 5 min en redes/videos
POMODORO = 25 * 60
MOTIVATE_EVERY = 60 * 60   # mensaje de ánimo con IA (también se guarda)
STRESS_WORK = 90 * 60      # 90 min sin pausa = toca descansar
RELAX_EVERY = 60 * 60      # no te ofrece relajarte más de una vez por hora
MEDITATION = 5 * 60
RELAX_URL = 'https://www.youtube.com/results?search_query=lofi+musica+relajante'
GRAVITY, TICK, S = 1.3, 50, 4

# ---------- colores (estilo Claude) ----------
KEY = '#ff00ff'                       # color "invisible" de las ventanas
ORANGE, CLAY = '#d97757', '#c96442'  # destello y botón de enviar: iguales en claro y oscuro
THEMES = {  # colores de la app de Claude en claro y en oscuro
    'light': dict(INK='#1f1e1d', SOFT='#73726c', LINE='#e8e6df', SURFACE='#ffffff', HOVER='#f4f3ee', BEIGE='#f0eee6',
                  FILL2='#efeee9', FILL2_H='#e4e2db', PRIMARY_H='#3d3c39', RING='#d9d6cc', RING_F='#a8a59c',
                  SHADOW='#ecebe5', MED='#f6e3d8'),
    'dark': dict(INK='#f0eee6', SOFT='#a6a39a', LINE='#45443f', SURFACE='#30302e', HOVER='#3b3a37', BEIGE='#1f1e1d',
                 FILL2='#3d3c39', FILL2_H='#4a4945', PRIMARY_H='#d9d6cc', RING='#55534e', RING_F='#85837b',
                 SHADOW='#262624', MED='#4a3128')}
THEME_NAMES = {'auto': 'Automático', 'light': 'Claro', 'dark': 'Oscuro'}

def apply_theme(name):
    globals().update(THEMES[name], CREAM=THEMES[name]['SURFACE'])

def system_dark():
    """True si Windows está en modo oscuro (Configuración > Personalización > Colores)."""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Microsoft\Windows\CurrentVersion\Themes\Personalize') as k:
            return winreg.QueryValueEx(k, 'AppsUseLightTheme')[0] == 0
    except OSError:
        return False

apply_theme('light')
SERIF = 'Georgia'                     # Claude habla en serif; lo demás va en sans
SANS, SANS_B, ICONS = 'Segoe UI', 'Segoe UI Semibold', 'Segoe MDL2 Assets'   # set_fonts() los mejora en Windows 11
PAL = {'#': '#d77757', 'h': '#eb9a7d', 'd': '#b45a3f', 'K': '#1f1a17', 'p': '#f29aa0',
       'L': '#3b4252', 'S': '#151922', 'B': '#c9ced6', 'b': '#99a0ac'}
CODE_COLORS = ('#7ee787', '#79c0ff', '#ffa657', '#d2a8ff', '#f2cc60')

# ---------- dibujos (cada letra es un pixel, ver PAL) ----------
# La mascota de Claude Code: sacada del logo de bloques que sale al abrirlo (filas duplicadas = píxeles cuadrados)
# h = luz (arriba-izquierda), d = sombra (abajo-derecha)
BODY = ["...hhhhhhhhhhh#...",
        "...h##########d...",
        "...h#K######K#d...",
        "...h#K######K#d...",
        ".hh#############d.",
        ".##############dd.",
        "...###########d...",
        "...dddddddddddd..."]
LEGS = {'stand':  ["....d.d....d.d....", "....d.d....d.d...."],
        'stepA':  ["....d.d....d.d....", "......d......d...."],
        'stepB':  ["....d.d....d.d....", "....d......d......"],
        'dangle': ["....d.d....d.d....", "...d...d..d...d..."]}
EYES = (5, 12)      # columna de cada ojo
HEART = [".pp.pp.", "ppppppp", ".ppppp.", "..ppp..", "...p..."]   # corazoncito que flota
ROWS = 16           # 5 filas libres arriba (notitas, "zZz", pomodoro) y 1 abajo para la sombra
COLS, PX = 46, 14   # 14 columnas libres a cada lado para sus cosas (laptop, cuadro, gráfica…)
WOOD, PAPER = '#8b5e3c', '#f5f2ea'
# Qué saca según la ventana que tengas abierta (el primero que coincida gana)
ACTIVITIES = [
    ('code', ('claude', 'visual studio code', 'cursor', 'pycharm', 'intellij', 'terminal', 'powershell', 'cmd.exe', 'github', 'windsurf', 'sublime')),
    ('chat', ('whatsapp', 'discord', 'slack', 'teams', 'telegram', 'outlook', 'gmail', 'mail')),
    ('music', ('spotify', 'music', 'soundcloud', 'deezer')),
    ('watch', DISTRACT),
    ('design', ('figma', 'photoshop', 'illustrator', 'canva', 'paint', 'blender', 'gimp', 'premiere', 'after effects', 'capcut')),
    ('data', ('excel', 'sheets', 'power bi', 'tableau', '.csv')),
    ('write', ('word', 'docs', 'notion', 'obsidian', 'notepad', 'onenote')),
    ('read', ('chrome', 'edge', 'firefox', 'brave', 'opera', 'pdf', 'acrobat')),
]
LABELS = {'code': 'Programando contigo', 'chat': 'Chateando', 'music': 'Bailando tu música', 'watch': 'Comiendo palomitas',
          'design': 'Pintando', 'data': 'Analizando datos', 'write': 'Escribiendo', 'read': 'Leyendo contigo',
          'idle': 'Mirándote', 'walk': 'Paseando', 'sit': 'Sentadito', 'look': 'Curioseando', 'stretch': 'Estirándose',
          'coffee': 'Tomando cafecito', 'happy': 'Feliz', 'think': 'Pensando con Claude',
          'climb': 'Trepando como arañita', 'cling': 'Colgado de una ventana', 'meditate': 'Meditando contigo',
          'wave': 'Saludándote', 'clap': 'Aplaudiendo', 'jump': 'Saltando de alegría', 'yawn': 'Bostezando',
          'shy': 'Sonrojado', 'spin': 'Dando vueltitas', 'nod': 'Asintiendo', 'dizzy': 'Mareado', 'pet': 'Disfrutando tus caricias',
          'startle': 'Asustado', 'chase': 'Persiguiendo tu mouse', 'butterfly': 'Mirando una mariposa', 'ball': 'Jugando con su pelota'}
GESTURES = {'wave': 0.5, 'clap': 0.3, 'jump': 0.3, 'yawn': 0.25, 'shy': 0.2, 'spin': 0.3, 'nod': 0.3, 'butterfly': 0.4}
REACT = {'dizzy', 'pet', 'startle'}
# Ajustes: (clave, nombre, opciones en orden; la primera es la de siempre)
QUIET_TIMES = (('15 min', 15), ('30 min', 30), ('1 hora', 60), ('2 horas', 120))

PREFS = [('move', 'Cuánto se mueve', ('Normal', 'Poco', 'Mucho')),
            ('climb', 'Trepar ventanas', ('Sí', 'No')),
            ('chase', 'Jugar con tu mouse', ('Sí', 'No')),
            ('talk', 'Cuánto habla', ('Normal', 'Poco')),
            ('sounds', 'Sonidos', ('No', 'Sí')),
            ('outfit', 'Ropita', ('Automática', 'Ninguna', 'Gorrito', 'Lentes', 'Audífonos')),
            ('lang', 'Idioma / Language', ('Automático', 'Español', 'English'))]   # reacciones a ti: nada las interrumpe
WORK = {name for name, _ in ACTIVITIES}
PROPS_LEFT = ('code', 'write', 'design', 'data')
LAPTOP = ["LLLLLLLLLLL...",
          "LSSSSSSSSSL...",
          "LSSSSSSSSSL...",
          "LSSSSSSSSSL...",
          "LSSSSSSSSSL...",
          "LSSSSSSSSSL...",
          "LLLLLLLLLLL...",
          "BBBBBBBBBBBBBB",
          ".bbbbbbbbbbbb."]


# ---------- lo que hace con la PC ----------
if sys.platform == 'win32':
    user32, kernel32 = ctypes.windll.user32, ctypes.windll.kernel32
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(1)   # que Tk y Windows usen los mismos píxeles
    except (AttributeError, OSError):
        pass

class _LII(ctypes.Structure):
    _fields_ = [('cbSize', ctypes.c_uint), ('dwTime', ctypes.c_uint)]

class RECT(ctypes.Structure):
    _fields_ = [(n, ctypes.c_long) for n in ('left', 'top', 'right', 'bottom')]

class POINT(ctypes.Structure):
    _fields_ = [('x', ctypes.c_long), ('y', ctypes.c_long)]

_WNDENUM = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p) if sys.platform == 'win32' else None

def idle_seconds():
    lii = _LII(); lii.cbSize = ctypes.sizeof(_LII)
    user32.GetLastInputInfo(ctypes.byref(lii))
    return (kernel32.GetTickCount() - lii.dwTime) / 1000

def active_title():
    h = user32.GetForegroundWindow()
    n = user32.GetWindowTextLengthW(h)
    buf = ctypes.create_unicode_buffer(n + 1)
    user32.GetWindowTextW(h, buf, n + 1)
    return buf.value

def work_area():
    r = RECT(); user32.SystemParametersInfoW(0x30, 0, ctypes.byref(r), 0)   # pantalla sin la barra de tareas
    return r

class MONITORINFO(ctypes.Structure):
    _fields_ = [('cbSize', ctypes.c_ulong), ('rcMonitor', RECT), ('rcWork', RECT), ('dwFlags', ctypes.c_ulong)]

def monitor_info(x, y):
    """Monitor que tiene el punto (x, y): su rectángulo completo y el que queda sin la barra de tareas."""
    mi = MONITORINFO(); mi.cbSize = ctypes.sizeof(MONITORINFO)
    user32.GetMonitorInfoW(user32.MonitorFromPoint(POINT(int(x), int(y)), 2), ctypes.byref(mi))
    return mi

def virtual_screen():
    """(izquierda, derecha) de todos tus monitores juntos."""
    left = user32.GetSystemMetrics(76)
    return left, left + user32.GetSystemMetrics(78)

def fullscreen_now():
    """True si la ventana activa ocupa todo su monitor: un juego, un video o una presentación."""
    h = user32.GetForegroundWindow()
    if not h:
        return False
    pid = ctypes.c_ulong(); user32.GetWindowThreadProcessId(h, ctypes.byref(pid))
    if pid.value == os.getpid():
        return False
    cls = ctypes.create_unicode_buffer(64); user32.GetClassNameW(h, cls, 64)
    if cls.value in ('Progman', 'WorkerW', 'Shell_TrayWnd'):  # el escritorio no cuenta
        return False
    r = RECT(); user32.GetWindowRect(h, ctypes.byref(r))
    m = monitor_info((r.left + r.right) // 2, (r.top + r.bottom) // 2).rcMonitor
    return r.left <= m.left and r.top <= m.top and r.right >= m.right and r.bottom >= m.bottom

def visible_windows():
    """Ventanas de verdad que se ven (no minimizadas ni maximizadas): a las que puede trepar."""
    out = []
    def check(hwnd, _):
        if not user32.IsWindowVisible(hwnd) or user32.IsIconic(hwnd) or user32.IsZoomed(hwnd):
            return True
        if not user32.GetWindowTextLengthW(hwnd):
            return True
        cloaked = ctypes.c_int(0)                              # ventanas "fantasma" de Windows 11
        ctypes.windll.dwmapi.DwmGetWindowAttribute(ctypes.c_void_p(hwnd), 14, ctypes.byref(cloaked), 4)
        pid = ctypes.c_ulong(); user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        r = RECT(); user32.GetWindowRect(hwnd, ctypes.byref(r))
        if not cloaked.value and pid.value != os.getpid() and r.right - r.left > 300 and r.bottom - r.top > 200 and r.top > 60:
            out.append((hwnd, r))
        return True
    user32.EnumWindows(_WNDENUM(check), 0)
    return out

def window_rect(hwnd):
    """Dónde está ahora esa ventana, o None si ya no se ve."""
    if not hwnd or not user32.IsWindowVisible(hwnd) or user32.IsIconic(hwnd) or user32.IsZoomed(hwnd):
        return None
    r = RECT(); user32.GetWindowRect(hwnd, ctypes.byref(r))
    return r

def cursor_pos():
    p = POINT(); user32.GetCursorPos(ctypes.byref(p))
    return p.x, p.y

def cursor_x():
    return cursor_pos()[0]

def foreground_rect():
    """Rectángulo de la ventana activa; 'mine' si es Claudecito; None si no sirve de piso."""
    h = user32.GetForegroundWindow()
    pid = ctypes.c_ulong(); user32.GetWindowThreadProcessId(h, ctypes.byref(pid))
    if pid.value == os.getpid():
        return 'mine'
    if not h or user32.IsZoomed(h) or user32.IsIconic(h):
        return None
    r = RECT(); user32.GetWindowRect(h, ctypes.byref(r))
    return r if r.top > 60 else None

# ---------- música que suena ahora (Spotify o YouTube Music, aunque esté minimizado) ----------

def process_name(hwnd):
    pid = ctypes.c_ulong(); user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    h = kernel32.OpenProcess(0x1000, False, pid.value)          # solo consulta, sin permisos especiales
    if not h:
        return ''
    buf, n = ctypes.create_unicode_buffer(260), ctypes.c_ulong(260)
    ok = kernel32.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(n))
    kernel32.CloseHandle(h)
    return os.path.basename(buf.value).lower() if ok else ''

def track_from_title(title, proc):
    """'Artista - Canción' si esa ventana está reproduciendo música; None si no."""
    low = title.lower()
    for suffix in (' - youtube music', ' - youtube'):           # en el navegador (Chrome, Brave, Edge…)
        if suffix in low:
            name = re.sub(r'^\(\d+\)\s*', '', title[:low.index(suffix)]).strip()   # quita el '(17) ' de avisos
            # shortcut: en YouTube normal solo cuenta si parece 'Artista - Canción'; algún video puede colarse
            return name if name and (suffix == ' - youtube music' or ' - ' in name) else None
    if proc == 'spotify.exe' and ' - ' in title:              # Spotify pone 'Artista - Canción' solo mientras suena
        return title.strip()
    return None

def focus_claude():
    """Trae al frente la ventana de Claude Code (la terminal o la app)."""
    found = []
    def check(hwnd, _):
        n = user32.GetWindowTextLengthW(hwnd)
        if n and user32.IsWindowVisible(hwnd) and not found:
            buf = ctypes.create_unicode_buffer(n + 1)
            user32.GetWindowTextW(hwnd, buf, n + 1)
            if 'claude' in buf.value.lower() and 'claudecito' not in buf.value.lower():
                found.append(hwnd)
        return True
    user32.EnumWindows(_WNDENUM(check), 0)
    if found:
        user32.ShowWindow(found[0], 9)                          # la restaura si estaba minimizada
        user32.SetForegroundWindow(found[0])

def now_playing():
    found = []
    def check(hwnd, _):
        n = user32.GetWindowTextLengthW(hwnd)
        if n and not found:
            buf = ctypes.create_unicode_buffer(n + 1)
            user32.GetWindowTextW(hwnd, buf, n + 1)
            t = buf.value
            if ' - ' in t:
                track = track_from_title(t, process_name(hwnd))
                if track:
                    found.append(track)
        return True
    user32.EnumWindows(_WNDENUM(check), 0)
    return found[0] if found else None


# ---------- conocerte: preguntas y lo que recuerda ----------
QUESTIONS = [  # (clave, pregunta, ayudita)
    ('name', '¿Cómo te gusta que te llame?', 'Tu nombre o apodo'),
    ('coffee', '¿Cómo te gusta el cafecito?', 'Por ejemplo: con leche y poquita azúcar'),
    ('music', '¿Qué música te gusta para trabajar?', 'Un género, un artista o una playlist'),
    ('series', '¿Qué serie te tiene enganchado ahora?', 'Una o varias, como quieras'),
    ('creators', '¿Qué streamers o youtubers sigues?', 'Sus nombres, para saber qué te gusta ver'),
    ('movies', '¿Cuáles son tus películas favoritas?', 'Así te recomiendo cosas que te van a gustar'),
    ('relax_music', '¿Y qué música te relaja?', 'La pondré cuando necesitemos un respiro'),
    ('snack', '¿Cuál es tu snack favorito?', ''),
    ('break', '¿Qué te gusta hacer en tus descansos?', ''),
    ('best_time', '¿A qué hora del día rindes más?', ''),
    ('motivation', '¿Qué te anima cuando estás cansado?', ''),
    ('dream', '¿Qué sueño quieres cumplir con lo que creas?', ''),
]
ABOUT = {'name': 'Te llamas', 'coffee': 'Tu cafecito', 'music': 'Música para trabajar', 'relax_music': 'Música que te relaja',
         'series': 'Tus series', 'creators': 'Streamers y youtubers', 'movies': 'Tus películas',
         'snack': 'Tu snack', 'break': 'En tus descansos', 'best_time': 'Rindes más', 'motivation': 'Te anima',
         'dream': 'Tu sueño'}
REACTIONS = {'name': '¡Encantado, {a}!', 'coffee': '¡Anotado! Café {a}, como te gusta.',
             'music': '¡Buena elección! La tendré en cuenta.', 'relax_music': '¡Perfecto! La pondré cuando descansemos.',
             'snack': '¡Mmm, {a}! Qué rico.', 'dream': 'Lo vamos a lograr juntos.',
             'series': '¡Buenísima! Te aviso cuando toque un capítulo.', 'creators': '¡Anotado! Ya sé a quién ver contigo.',
             'movies': '¡Qué buen gusto! Te recomendaré cosas parecidas.'}
SEEN = {'creators': 'Lo que más ves en directo', 'series': 'Lo que más ves'}   # aprendido de lo que ves, sin preguntarte

EPISODE = re.compile(r'(?:^|[\s(\-–:|,])(?:(?:S|T|Temporada|Season)\s*(\d+)\s*[:,.\-]?\s*)?'
                     r'(?:E|Ep\.?|Episodio|Episode|Cap(?:ítulo|itulo|\.)?)\s*(\d+)\b', re.I)

def episode_of(text):
    """'T1 E5' si el título dice qué capítulo es; '' si no."""
    m = EPISODE.search(text)
    return (f'T{int(m[1])} E{int(m[2])}' if m[1] else f'capítulo {int(m[2])}') if m else ''

def watching_from_title(title):
    """('creators', 'Ibai', '') si estás viendo un directo en Twitch; ('series', 'One Piece', 'capítulo 1071') en
    plataformas de series. shortcut: depende de cómo cada página titula su pestaña; Netflix no dice qué ves."""
    t = re.sub(r'^\(\d+\)\s*', '', title).strip()
    for pat, kind in ((r'^(.+?) - Twitch$', 'creators'), (r'^(?:Watch )?(.+?) - (?:Watch on )?Crunchyroll$', 'series'),
                      (r'^(?:Watch |Ver )?(.+?) \| Disney\+$', 'series'), (r'^Prime Video: (.+)$', 'series'),
                      (r'^(.+?) \| Max$', 'series')):
        m = re.match(pat, t, re.I)
        if m and m[1].strip().lower() not in ('twitch', 'home', 'inicio', 'browse', 'explorar', 'following', 'siguiendo'):
            name, ep = m[1].strip(), episode_of(m[1]) if kind == 'series' else ''
            if ep:                                              # 'One Piece Episode 1071 - El título' -> 'One Piece'
                name = EPISODE.split(name)[0].strip(' -–:|,')
            return kind, re.sub(r'\s*\(.*?\)$', '', name).strip(), ep
    return None
ASK_EVERY = 90 * 60        # una pregunta cada hora y media como mucho…
ASKS_PER_DAY = 3           # …y no más de 3 al día
COFFEE_EVERY = 150 * 60    # te ofrece cafecito cada 2 horas y media de trabajo

def top_artists(tracks, n=3):
    artists = [t.split(' - ')[0].strip() for t in tracks if ' - ' in t]
    return sorted(set(artists), key=lambda a: -artists.count(a))[:n]


def round_corners(win):
    """Esquinas redondeadas nativas de Windows 11 (en Windows 10 no hace nada)."""
    try:
        win.update_idletasks()
        hwnd = user32.GetParent(win.winfo_id())
        ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd, 33, ctypes.byref(ctypes.c_int(2)), 4)
    except (AttributeError, OSError):
        pass

def round_rect(c, x1, y1, x2, y2, r, **kw):
    pts = [x1 + r, y1, x2 - r, y1, x2, y1, x2, y1 + r, x2, y2 - r, x2, y2, x2 - r, y2,
           x1 + r, y2, x1, y2, x1, y2 - r, x1, y1 + r, x1, y1]
    return c.create_polygon(pts, smooth=True, **kw)

def set_fonts(root):
    global SANS, SANS_B, ICONS
    import tkinter.font as tkfont
    fam = set(tkfont.families(root))
    if 'Segoe UI Variable Text' in fam:
        SANS, SANS_B = 'Segoe UI Variable Text', 'Segoe UI Variable Text Semibold'
    if 'Segoe Fluent Icons' in fam:
        ICONS = 'Segoe Fluent Icons'

def draw_spark(c, cx, cy, r, color=ORANGE):
    """El destello de Claude: rayos gruesos de punta redonda, de largos distintos."""
    import math
    for i, k in enumerate((1, .72, .92, .66, .98, .78, .88, .7, .95, .74)):
        a = math.pi * 2 * i / 10 + .3
        c.create_line(cx, cy, cx + math.cos(a) * r * k, cy + math.sin(a) * r * k, fill=color, width=2 if r > 7 else 1.5, capstyle='round')

def spark_icon(parent, size=22):
    c = tk.Canvas(parent, width=size, height=size, bg=parent['bg'], highlightthickness=0)
    draw_spark(c, size / 2, size / 2, size / 2 - 2)
    return c

def spark_header(win, title, sub=''):
    """Encabezado con el asterisco de Claude, título y una línea suave."""
    head = tk.Frame(win, bg=SURFACE); head.pack(fill='x', padx=16, pady=(14, 4))
    spark_icon(head).pack(side='left', anchor='n', pady=2)
    box = tk.Frame(head, bg=SURFACE); box.pack(side='left', padx=(8, 0))
    tk.Label(box, text=title, bg=SURFACE, fg=INK, font=(SANS_B, 11)).pack(anchor='w')
    if sub:
        tk.Label(box, text=sub, bg=SURFACE, fg=SOFT, font=(SANS, 9)).pack(anchor='w')
    return head

def pill(parent, text, cmd, kind='secondary', icon=False):
    """Botón redondeado. kind: primary (oscuro), secondary (gris), ghost (solo texto), brand (enviar a Claude)."""
    import tkinter.font as tkfont
    base = parent['bg']
    bg, fg, hover = {'primary': (INK, SURFACE, PRIMARY_H), 'secondary': (FILL2, INK, FILL2_H),
                     'ghost': (base, SOFT, HOVER), 'brand': (CLAY, '#ffffff', '#b3553a')}[kind]
    font = (ICONS, 11) if icon else (SANS if kind == 'ghost' else SANS_B, 10)
    w, h = (30, 30) if icon else (tkfont.Font(font=font).measure(text) + 28, 32)
    c = tk.Canvas(parent, width=w, height=h, bg=base, highlightthickness=0, cursor='hand2')
    shape = round_rect(c, 0, 0, w, h, 8, fill=bg, outline=bg)
    c.create_text(w / 2, h / 2, text=text, fill=fg, font=font)
    c.bind('<Enter>', lambda _: c.itemconfig(shape, fill=hover, outline=hover))
    c.bind('<Leave>', lambda _: c.itemconfig(shape, fill=bg, outline=bg))
    c.bind('<Button-1>', lambda _: cmd())
    return c

def soft_bubble(parent, text, wrap=260):
    """Tu mensaje en el chat: globito beige, como en Claude."""
    c = tk.Canvas(parent, bg=parent['bg'], highlightthickness=0)
    t = c.create_text(12, 8, text=text, anchor='nw', width=wrap, font=(SANS, 10), fill=INK)
    x2, y2 = c.bbox(t)[2:]
    c.config(width=x2 + 12, height=y2 + 8)
    c.tag_lower(round_rect(c, 0, 0, x2 + 12, y2 + 8, 12, fill=BEIGE, outline=BEIGE), t)
    return c

def composer(parent, placeholder, on_send, icon='\uE74A', width=340):
    """Cajita para escribir con su botón, como la de Claude. Devuelve (canvas, entry)."""
    c = tk.Canvas(parent, width=width, height=48, bg=parent['bg'], highlightthickness=0)
    ring = round_rect(c, 1, 1, width - 1, 47, 14, fill=SURFACE, outline=RING)
    e = tk.Entry(c, bd=0, relief='flat', font=(SANS, 10), fg=SOFT, bg=SURFACE, insertbackground=INK)
    e.insert(0, placeholder); e.empty = True
    c.create_window(14, 24, window=e, anchor='w', width=width - 64)

    def go(_=None):
        text = '' if e.empty else e.get().strip()
        if text:
            e.delete(0, 'end')
            on_send(text)
    def typing(ev):
        if e.empty and ev.keysym not in ('Return', 'Escape', 'Tab'):
            e.delete(0, 'end'); e.config(fg=INK); e.empty = False
    c.create_window(width - 9, 24, window=pill(c, icon, go, 'brand', icon=True), anchor='e')
    e.bind('<Key>', typing); e.bind('<Return>', go)
    e.bind('<FocusIn>', lambda _: c.itemconfig(ring, outline=RING_F))
    e.bind('<FocusOut>', lambda _: c.itemconfig(ring, outline=RING))
    return c, e

def popup(root):
    w = tk.Toplevel(root)
    w.overrideredirect(True); w.attributes('-topmost', True); w.configure(bg=CREAM)
    return w


# ---------- memoria: qué estábamos haciendo con Claude ----------
TAG = re.compile(r'<([\w-]+)[^>]*>.*?</\1>', re.S)

def clean(text):
    t = TAG.sub('', text).strip()
    if not t or t.startswith(('<', '[Request interrupted')):
        return ''
    return ' '.join(t.split())

def session_info(path):
    """Primer mensaje (qué creamos) y último (qué hacemos) que escribiste en una sesión de Claude Code."""
    first = last = cwd = ''
    with open(path, encoding='utf-8', errors='ignore') as fh:
        for line in fh:
            if '"type":"user"' not in line:
                continue
            try:
                d = json.loads(line)
            except ValueError:
                continue
            if d.get('isSidechain') or d.get('isCompactSummary'):
                continue
            c = d.get('message', {}).get('content')
            blocks = [c] if isinstance(c, str) else [b.get('text', '') for b in (c or []) if isinstance(b, dict) and b.get('type') == 'text']
            for b in blocks:
                t = clean(b)
                if t:
                    first = first or t
                    last, cwd = t, d.get('cwd', cwd)
    return {'first': first, 'last': last, 'cwd': cwd} if first else None

def latest_session():
    files = sorted((f for f in glob.glob(os.path.join(PROJECTS, '*', '*.jsonl')) if 'claudecito-ai' not in f),
                   key=os.path.getmtime, reverse=True)
    for f in files[:5]:
        info = session_info(f)
        if info:
            return info
    return None

# ---------- inteligencia: Claudecito le pregunta a Claude con tu propia sesión de Claude Code ----------
AI_DIR = os.path.expanduser('~/.claudecito-ai')   # carpeta aparte, para no mezclar sus charlas con tus proyectos
PERSONA = ('Eres Claudecito, la mascota de escritorio de Claude Code: un bichito naranja, tierno y muy productivo que '
           'acompaña al usuario mientras trabaja. Hablas en español, con calidez, energía y frases cortas. '
           'Nunca uses markdown, comillas ni emojis.\n\n')
MOTIVATION = ['Vas muy bien. ¡Sigue así!', 'Paso a paso, lo estamos logrando.', 'Hecho es mejor que perfecto.',
              '¡Qué buen ritmo llevas!', 'Toma agüita y seguimos.', 'Esto va a quedar genial.']
DOING = {'code': 'programando', 'chat': 'chateando', 'music': 'escuchando música', 'watch': 'viendo videos',
         'design': 'diseñando', 'data': 'trabajando con datos', 'write': 'escribiendo', 'read': 'leyendo en el navegador'}

def claude_exe():
    found = shutil.which('claude')
    if found:
        return found
    hits = glob.glob(os.path.join(os.environ.get('LOCALAPPDATA', ''), 'Claude-Data', '*', 'claude-code', '*', '*', 'claude.exe'))
    return max(hits, key=os.path.getmtime) if hits else None   # la versión más nueva que trae la app de Claude

def ask_claude(prompt, timeout=90):
    """Respuesta de Claude (modelo rápido) o None si no se pudo."""
    exe = claude_exe()
    if not exe:
        return None
    os.makedirs(AI_DIR, exist_ok=True)
    try:
        if LANG['v'] == 'en':                                    # responde en el idioma de la app
            prompt += '\n\nAnswer in English, even though these instructions are in Spanish.'
        r = subprocess.run([exe, '-p', PERSONA + prompt, '--model', 'haiku'], capture_output=True, text=True,
                           encoding='utf-8', errors='ignore', timeout=timeout, cwd=AI_DIR,
                           creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except (OSError, subprocess.TimeoutExpired):
        return None
    out = r.stdout.strip()
    return out if r.returncode == 0 and out else None

def auth_verdict(info, now=None):
    """Estado de la sesión de Claude Code (de `claude auth status`): ('ok'|'soon'|'off', fecha de vencimiento)."""
    if not info or not info.get('loggedIn'):
        return 'off', None
    try:
        end = datetime.datetime.fromisoformat(info['loginExpiresAt'].replace('Z', '+00:00'))
    except (KeyError, ValueError, AttributeError):
        return 'ok', None
    left = (end - (now or datetime.datetime.now(datetime.timezone.utc))).total_seconds()
    return ('off' if left <= 0 else 'soon' if left < 3 * 86400 else 'ok'), end.astimezone()

def auth_status():
    exe = claude_exe()
    if not exe:
        return None
    try:
        r = subprocess.run([exe, 'auth', 'status'], capture_output=True, text=True, encoding='utf-8', errors='ignore',
                           timeout=30, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        return json.loads(r.stdout)
    except (OSError, subprocess.TimeoutExpired, ValueError):
        return None

MONTHS = dict(zip('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(), 'ene feb mar abr may jun jul ago sep oct nov dic'.split()))

DAYS = ('el lunes', 'el martes', 'el miércoles', 'el jueves', 'el viernes', 'el sábado', 'el domingo')

def nice_reset(raw, now=None):
    """'Dec 15, 2:30am' -> 'hoy a las 2:30 a. m.' (o 'mañana…', 'el sábado…', 'el 2 de ene…')."""
    m = re.fullmatch(r'(?:(\w{3}) (\d{1,2}),? )?(\d{1,2})(?::(\d\d))?\s*([ap])m', (raw or '').strip(), re.I)
    if not m or (m.group(1) and m.group(1).title() not in MONTHS):
        return re.sub(r'\b(' + '|'.join(MONTHS) + r')\b', lambda x: MONTHS[x.group(1)], raw or '')
    mon, day, h, mi, ap = m.groups()
    now = now or datetime.datetime.now()
    when = now.date()
    if mon:
        when = datetime.date(now.year, list(MONTHS).index(mon.title()) + 1, int(day))
        if when < now.date() - datetime.timedelta(days=1):
            when = when.replace(year=now.year + 1)
    hour = f'{int(h)}' + (f':{mi}' if mi else '') + (' a. m.' if ap.lower() == 'a' else ' p. m.')
    at = ('a la ' if int(h) == 1 else 'a las ') + hour
    gap = (when - now.date()).days
    day = ('hoy' if gap == 0 else 'mañana' if gap == 1 else DAYS[when.weekday()] if 1 < gap < 7
           else f'el {when.day} de {list(MONTHS.values())[when.month - 1]}')
    return f'{day} {at}'

def parse_usage(text, now=None):
    """Del texto de /usage: [{'name', 'pct', 'resets'}] para la sesión de 5 h y la semana."""
    out = []
    for m in re.finditer(r'^Current (session|week)(?: \(([^)]*)\))?: (\d+)% used.*?(?:resets (.+?))?(?: \(|$)', text or '', re.M):
        kind, which, pct, resets = m.groups()
        which = re.sub(r'^(.+) only$', r'solo \1', which or '')
        name = 'Sesión actual' if kind == 'session' else 'Esta semana' + ('' if not which or which == 'all models' else f' ({which})')
        resets = nice_reset(resets, now) if resets else ''
        h, d = re.search(r'(\d+)h(?: (\d+)m)? of (\d+)h', m.group(0)), re.search(r'day (\d+) of (\d+)', m.group(0))
        spent = (f'{h[1]} h' + (f' {h[2]} min' if h[2] else '') + f' de {h[3]} h' if h else f'día {d[1]} de {d[2]}' if d else '')
        out.append({'name': name, 'pct': int(pct), 'resets': resets, 'spent': spent})
    return out

TIPS = [(r'Start fresh when you switch tasks.*', 'Conversaciones largas: empieza de cero al cambiar de tarea (/clear)'),
        (r'See what fills your context.*', 'Mucho contexto cargado: mira qué lo llena (/context)'),
        (r"Turn off (.+) when you don't need it.*", r'\1 siempre encendido: apágalo si no lo usas')]

def usage_details(text):
    """Lo que más gasta tu uso, por periodo: [{'name', 'requests', 'sessions', 'tips': [(pct, texto)], 'top': [texto]}]."""
    out = []
    for line in (text or '').splitlines():
        m = re.match(r'^Last (24h|7d) · (\d+) requests? · (\d+) sessions?', line)
        if m:
            out.append({'name': 'Últimas 24 h' if m[1] == '24h' else 'Últimos 7 días', 'requests': int(m[2]),
                        'sessions': int(m[3]), 'tips': [], 'top': []})
            continue
        if not out or not line.startswith(' '):
            continue
        tip, top = re.match(r'^\s+(\d+)%\s+(.+)$', line), re.match(r'^\s+Top (skills|MCP servers): (.+)$', line)
        if tip:
            text_es = next((re.sub(a, b, tip[2]) for a, b in TIPS if re.fullmatch(a, tip[2])), tip[2].replace(' · run ', ' · '))
            out[-1]['tips'].append((int(tip[1]), text_es))
        elif top:
            out[-1]['top'].append(('Habilidades: ' if top[1] == 'skills' else 'Conexiones: ') + top[2])
    return out

def usage_status():
    """Tu uso del plan, tal como lo muestra /usage en Claude Code (no gasta tokens). None si no se pudo."""
    exe = claude_exe()
    if not exe:
        return None
    os.makedirs(AI_DIR, exist_ok=True)
    try:
        r = subprocess.run([exe, '-p', '/usage', '--output-format', 'json'], capture_output=True, text=True, encoding='utf-8',
                           errors='ignore', timeout=60, cwd=AI_DIR, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        text = json.loads(r.stdout).get('result', '')
        limits = parse_usage(text)
        return {'limits': limits, 'details': usage_details(text)} if limits else None
    except (OSError, subprocess.TimeoutExpired, ValueError, AttributeError):
        return None

def parse_json(text):
    """Saca el primer {...} de la respuesta de la IA."""
    m = re.search(r'\{.*\}', text or '', re.S)
    try:
        return json.loads(m.group(0)) if m else None
    except ValueError:
        return None

def today():
    return datetime.date.today().isoformat()


def project_name(cwd):
    return 'una sesión sin carpeta' if not cwd or 'scratch-workspaces' in cwd else os.path.basename(cwd.rstrip('\\/'))

def short(t, n=110):
    return t if len(t) <= n else t[:n - 1] + '…'


def load():
    try:
        with open(DATA, encoding='utf-8') as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {'tasks': []}

def save(d):
    with open(DATA, 'w', encoding='utf-8') as fh:
        json.dump(d, fh, ensure_ascii=False, indent=1)


# ---------- idioma: español o inglés ----------
LANG = {'v': 'es'}
EN = {
    # menú y ventanas
    '¿En qué íbamos?': 'Where were we?', 'Hablar': 'Talk', 'Tus tareas': 'Your tasks', 'Plan de hoy': "Today's plan",
    'Tu uso de Claude': 'Your Claude usage', 'Cuidarte': 'Taking care of you', 'Relajarme un rato': 'Relax for a bit',
    'Enfoque de 25 min': '25-min focus', 'Parar el enfoque': 'Stop focus', 'No molestar': 'Do not disturb', '¿Cuánto tiempo te dejo tranquilo?': 'How long should I leave you alone?',
    'Los permisos de Claude sí te los muestro.': "I'll still show you Claude's permission requests.",
    'Volver a molestar': 'Back to normal', 'Lo que sé de ti': 'What I know about you',
    'Abrir la carpeta del proyecto': 'Open the project folder', 'Tema': 'Theme', 'Ajustes': 'Settings',
    'Iniciar con Windows': 'Start with Windows', 'Cerrar Claudecito': 'Close Claudecito', 'Cerrar': 'Close', 'Listo': 'Done',
    'Haz clic en una opción para cambiarla': 'Click an option to change it',
    'Cuánto se mueve': 'How much it moves', 'Trepar ventanas': 'Climb windows', 'Jugar con tu mouse': 'Play with your mouse',
    'Cuánto habla': 'How much it talks', 'Sonidos': 'Sounds', 'Ropita': 'Outfit', 'Idioma / Language': 'Language / Idioma',
    'Normal': 'Normal', 'Poco': 'A little', 'Mucho': 'A lot', 'Sí': 'Yes', 'No': 'No', 'Automática': 'Automatic',
    'Automático': 'Automatic', 'Ninguna': 'None', 'Gorrito': 'Santa hat', 'Lentes': 'Sunglasses', 'Audífonos': 'Headphones',
    'Claro': 'Light', 'Oscuro': 'Dark', 'Español': 'Español', 'English': 'English',
    # estados
    'Programando contigo': 'Coding with you', 'Chateando': 'Chatting', 'Bailando tu música': 'Dancing to your music',
    'Comiendo palomitas': 'Eating popcorn', 'Pintando': 'Painting', 'Analizando datos': 'Analyzing data',
    'Escribiendo': 'Writing', 'Leyendo contigo': 'Reading with you', 'Mirándote': 'Watching you', 'Paseando': 'Strolling',
    'Sentadito': 'Sitting', 'Curioseando': 'Looking around', 'Estirándose': 'Stretching', 'Tomando cafecito': 'Having coffee',
    'Feliz': 'Happy', 'Pensando con Claude': 'Thinking with Claude', 'Trepando como arañita': 'Climbing like a spider',
    'Colgado de una ventana': 'Hanging on a window', 'Meditando contigo': 'Meditating with you', 'Saludándote': 'Waving at you',
    'Aplaudiendo': 'Clapping', 'Saltando de alegría': 'Jumping for joy', 'Bostezando': 'Yawning', 'Sonrojado': 'Blushing',
    'Dando vueltitas': 'Spinning', 'Asintiendo': 'Nodding', 'Durmiendo': 'Sleeping', 'Mareado': 'Dizzy',
    'Disfrutando tus caricias': 'Enjoying your pets', 'Asustado': 'Startled', 'Persiguiendo tu mouse': 'Chasing your mouse',
    'Mirando una mariposa': 'Watching a butterfly', 'Jugando con su pelota': 'Playing with its ball',
    # lo que sabe de ti
    'Te llamas': 'Your name', 'Tu cafecito': 'Your coffee', 'Música para trabajar': 'Music for work',
    'Música que te relaja': 'Music that relaxes you', 'Tus series': 'Your series', 'Streamers y youtubers': 'Streamers and YouTubers',
    'Tus películas': 'Your movies', 'Tu snack': 'Your snack', 'En tus descansos': 'On your breaks', 'Rindes más': 'You work best',
    'Te anima': 'Cheers you up', 'Tu sueño': 'Your dream', 'Lo que más escuchas': 'What you play most',
    'Lo que más ves en directo': 'What you watch live most', 'Lo que más ves': 'What you watch most',
    'Todavía nada. ¡Cuéntame de ti!': 'Nothing yet. Tell me about you!', 'Pregúntame algo': 'Ask me something',
    'Olvidar todo': 'Forget everything', 'Listo, lo olvidé todo. Empezamos de cero.': 'Done, I forgot everything. Fresh start.',
    '¡Ya me contaste todo!': 'You already told me everything!', '¡Ya te conozco un montón!': 'I already know you so well!',
    'Conociéndote': 'Getting to know you', 'Escribe tu respuesta': 'Type your answer', 'Ahora no': 'Not now',
    '¡Va! Otro día me cuentas.': 'Okay! Tell me another day.', '¡Anotado! Ya te conozco un poquito más.': 'Noted! I know you a little better now.',
    '¿Cómo te gusta que te llame?': 'What should I call you?', 'Tu nombre o apodo': 'Your name or nickname',
    '¿Cómo te gusta el cafecito?': 'How do you like your coffee?', 'Por ejemplo: con leche y poquita azúcar': 'For example: with milk and a little sugar',
    '¿Qué música te gusta para trabajar?': 'What music do you like to work to?', 'Un género, un artista o una playlist': 'A genre, an artist or a playlist',
    '¿Qué serie te tiene enganchado ahora?': 'What series are you hooked on right now?', 'Una o varias, como quieras': 'One or several, as you like',
    '¿Qué streamers o youtubers sigues?': 'Which streamers or YouTubers do you follow?',
    'Sus nombres, para saber qué te gusta ver': 'Their names, so I know what you like to watch',
    '¿Cuáles son tus películas favoritas?': 'What are your favorite movies?', 'Así te recomiendo cosas que te van a gustar': "So I can recommend things you'll like",
    '¿Y qué música te relaja?': 'And what music relaxes you?', 'La pondré cuando necesitemos un respiro': "I'll play it when we need a break",
    '¿Cuál es tu snack favorito?': "What's your favorite snack?", '¿Qué te gusta hacer en tus descansos?': 'What do you like to do on breaks?',
    '¿A qué hora del día rindes más?': 'What time of day do you work best?', '¿Qué te anima cuando estás cansado?': 'What cheers you up when you are tired?',
    '¿Qué sueño quieres cumplir con lo que creas?': 'What dream do you want to reach with what you build?',
    '¡Buena elección! La tendré en cuenta.': "Good choice! I'll keep it in mind.", '¡Perfecto! La pondré cuando descansemos.': "Perfect! I'll play it on our breaks.",
    'Lo vamos a lograr juntos.': "We'll make it happen together.", '¡Buenísima! Te aviso cuando toque un capítulo.': "Great one! I'll let you know when it's episode time.",
    '¡Anotado! Ya sé a quién ver contigo.': 'Noted! Now I know who to watch with you.', '¡Qué buen gusto! Te recomendaré cosas parecidas.': "Great taste! I'll recommend similar things.",
    # Claude y permisos
    'Claude te pide permiso': 'Claude needs your permission', 'Apruébalo o recházalo en Claude Code.': 'Approve or deny it in Claude Code.',
    'Ir a Claude Code': 'Go to Claude Code', 'Sabe en qué estás trabajando': 'Knows what you are working on',
    'Escríbele a Claudecito': 'Write to Claudecito', '¡Commit! 🎉': 'Commit! 🎉', 'Tests en verde ✓': 'Tests are green ✓',
    'Tests en rojo. Lo sacamos juntos 💪': "Tests are red. We'll fix it together 💪", '¡Ay, me da cosquillas!': 'Hey, that tickles!',
    '¡Hola! ¿Me das una tarea? Clic derecho.': 'Hi! Want to give me a task? Right-click.', 'Me alegra acompañarte.': 'Happy to keep you company.',
    '¡Aquí estoy! Dame una tarea con clic derecho.': "I'm here! Give me a task with a right-click.",
    'Ahora no pude hablar con Claude. Revisemos mi conexión.': "I couldn't talk to Claude just now. Let's check my connection.",
    '¿Qué necesitas? Te recuerdo en qué íbamos, te ayudo con un error o te doy ánimos.': 'What do you need? I can remind you where we were, help with an error or cheer you on.',
    # uso
    'Sesión actual': 'Current session', 'Esta semana': 'This week', 'Qué está gastando tu uso': 'What is using up your usage',
    'Últimas 24 h': 'Last 24 h', 'Últimos 7 días': 'Last 7 days', 'Te aviso si pasas el 80%.': "I'll warn you if you pass 80%.",
    '24 h': '24 h', '7 días': '7 days', 'Guarda lo importante y deja lo pesado para después.': 'Save what matters and leave heavy work for later.',
    'Vamos bien, solo para que lo sepas.': 'All good, just so you know.',
    'Ahora no pude ver tu uso. Revisa que Claude Code tenga tu sesión abierta.': "I couldn't see your usage. Check that Claude Code is signed in.",
    'Conversaciones largas: empieza de cero al cambiar de tarea (/clear)': 'Long conversations: start fresh when you switch tasks (/clear)',
    'Mucho contexto cargado: mira qué lo llena (/context)': 'Lots of context loaded: see what fills it (/context)',
    # cuidarte
    'Un respiro': 'A breather', 'Algo que me guste': 'Something I like', 'Meditar': 'Meditate', 'Meditar 5 min': 'Meditate 5 min',
    'Una idea para ti': 'An idea for you', 'Buen trabajo hoy': 'Good work today', 'Sí, propónme algo': 'Yes, suggest something',
    '¿Te propongo un plan para la noche con lo que te gusta?': 'Want me to suggest an evening plan with things you like?',
    'Una peli, un capítulo, un directo o algo distinto.': 'A movie, an episode, a stream or something different.',
    'Hagamos una pausa. ¿Te propongo algo de lo que te gusta, ponemos música o meditamos 5 minutos?': 'Let’s take a break. Should I suggest something you like, play music or meditate for 5 minutes?',
    '¿Y si meditamos 5 minutos? Nos ayudará a pensar mucho mejor a los dos.': 'How about 5 minutes of meditation? It will help us both think better.',
    'Hagamos una pausa juntos. ¿Música o meditamos 5 minutos?': "Let's take a break together. Music or 5 minutes of meditation?",
    '¡A relajarnos juntos!': "Let's relax together!", 'Respira conmigo, sigue el círculo.': 'Breathe with me, follow the circle.',
    '¿Mejor? Ahora sí, con la mente clara.': 'Better? Now with a clear mind.', '¿Una caminata corta?': 'A short walk?',
    'Cafecito': 'Coffee', '¡Sí, porfa!': 'Yes, please!', '25 minutos de enfoque. ¡A darle!': '25 minutes of focus. Let’s go!',
    '¡Pomodoro listo! Descansa 5 minutos.': 'Pomodoro done! Rest for 5 minutes.', 'Inhala': 'Breathe in', 'Sostén': 'Hold', 'Exhala': 'Breathe out',
    # tareas y plan
    'Agrega una tarea': 'Add a task', 'Todo listo. Agrega una tarea abajo.': 'All done. Add a task below.',
    '¡Bien hecho!': 'Well done!', '¡Una menos!': 'One down!', '¡Eres una máquina!': 'You are a machine!',
    '¿En qué trabajaremos hoy?': 'What will we work on today?', '¿Qué tienes preparado para hoy?': 'What do you have planned for today?',
    '¡Me encanta ese plan! Vamos con todo.': 'I love that plan! Let’s go for it.', '¡Va! Aquí estoy si me necesitas.': "Okay! I'm here if you need me.",
    '¡Hola! Soy Claudecito': "Hi! I'm Claudecito", '¡A programar!': "Let's code!", 'No encuentro la carpeta del proyecto.': "I can't find the project folder.",
    'Ya no apareceré al encender la PC.': "I won't show up when you turn on your PC.", 'Listo, apareceré al encender la PC.': "Done, I'll show up when you turn on your PC.",
    'Te veo saltando de ventana en ventana.': 'I see you jumping from window to window.', 'Oye… ¿volvemos a lo nuestro?': 'Hey… back to our thing?',
    '¡Volví! Te hago compañía otra vez.': "I'm back! Keeping you company again.", 'Shh… no te molesto por 1 hora.': "Shh… I won't bother you for 1 hour.",
    '¡Logro!': 'Achievement!',
    # conexión
    'Mi conexión con Claude': 'My connection to Claude', 'Reconectar ahora': 'Reconnect now',
    'Toma un minuto: se abre una ventana para iniciar sesión.': 'It takes a minute: a sign-in window opens.',
    'No encontré Claude Code para reconectar.': "I couldn't find Claude Code to reconnect.",
    'Sigue los pasos en la ventana que se abrió. Vuelvo a mirar en 2 minutos.': "Follow the steps in the window that opened. I'll check again in 2 minutes.",
    'Se cerró mi conexión con Claude: sin ella no puedo saludarte ni darte ánimos con IA.': "My connection to Claude closed: without it I can't greet you or cheer you on with AI.",
    # instalador
    'Claudecito ya está contigo': 'Claudecito is with you', 'Claudecito se despidió': 'Claudecito said goodbye',
    'Abre una sesión nueva de Claude Code para que te acompañe.': 'Open a new Claude Code session so it can keep you company.',
    'Lo que aprendió de ti queda guardado por si vuelves.': 'What it learned about you stays saved in case you come back.',
    'Te avisa cuando Claude termina o te necesita': 'It lets you know when Claude finishes or needs you',
    'Ya no recibe avisos de Claude Code': 'It no longer gets notices from Claude Code', 'Aparecerá al encender la PC': 'It will show up when you turn on your PC',
    'Ya no aparecerá al encender la PC': 'It will no longer show up when you turn on your PC',
    'No pude conectar los avisos de Claude Code. Claudecito funciona igual.': "I couldn't connect Claude Code notices. Claudecito still works.",
    'Vas muy bien. ¡Sigue así!': "You're doing great. Keep it up!", 'Paso a paso, lo estamos logrando.': "Step by step, we're getting there.",
    'Hecho es mejor que perfecto.': 'Done is better than perfect.', '¡Qué buen ritmo llevas!': "What a great pace!",
    'Toma agüita y seguimos.': "Drink some water and let's keep going.", 'Esto va a quedar genial.': 'This is going to turn out great.',
    'Actualizando…': 'Updating…', 'Inhala…': 'Breathe in…', 'Exhala…': 'Breathe out…', 'Sostén…': 'Hold…', 'Pensando…': 'Thinking…',
    'buscar en internet': 'search the web', 'pedir ayuda a otro agente': 'ask another agent for help', 'música': 'music',
}
# Frases que cambian (llevan nombres, números o lo que hace Claude): se traducen por partes, en orden
EN_PATTERNS = [(re.compile(a), b) for a, b in [
    (r'^Claude está ', 'Claude is '), (r'^¡Claude terminó! ✓', 'Claude is done! ✓'), (r'^Claude te necesita 👋', 'Claude needs you 👋'),
    (r'^Quiere ', 'It wants to '), (r'\beditando\b', 'editing'), (r'\bleyendo en el navegador\b', 'reading in the browser'),
    (r'\bleyendo\b', 'reading'), (r'\bcorriendo los tests\b', 'running the tests'), (r'\bbuscando en internet\b', 'searching the web'),
    (r'\bbuscando en el código\b', 'searching the code'), (r'\busando la terminal\b', 'using the terminal'),
    (r'\busando una conexión\b', 'using a connection'), (r'\busando\b', 'using'), (r'\bhaciendo un commit\b', 'making a commit'),
    (r'\bordenando sus pendientes\b', 'organizing its to-dos'), (r'\bpidiendo ayuda a otro agente\b', 'asking another agent for help'),
    (r'\bun archivo\b', 'a file'), (r'\bcorrer un comando\b', 'run a command'), (r'\babrir una página\b', 'open a page'),
    (r'\beditar\b', 'edit'), (r'\bescribir\b', 'write'), (r'\bleer\b', 'read'), (r'\busar una herramienta\b', 'use a tool'),
    (r'\bhaciéndote una pregunta\b', 'asking you a question'), (r'\bhacerte una pregunta\b', 'ask you a question'),
    (r'\bmostrándote su plan\b', 'showing you its plan'), (r'\bmostrarte su plan\b', 'show you its plan'),
    (r'^Shh… no te molesto por (.+)\.$', r"Shh… I won't bother you for \1."), (r'\b(\d) horas?\b', lambda m: m[1] + (' hour' if m[1] == '1' else ' hours')),
    (r'\btrabajando\b', 'working'), (r'\bprogramando\b', 'coding'), (r'\bescuchando música\b', 'listening to music'),
    (r'\bviendo videos\b', 'watching videos'), (r'\bdiseñando\b', 'designing'), (r'\btrabajando con datos\b', 'working with data'),
    (r'\bescribiendo\b', 'writing'), (r'\bchateando\b', 'chatting'),
    (r'^Vas en (\d+)% de ', r"You're at \1% of "), (r'sesión actual', 'the current session'), (r'esta semana', 'this week'),
    (r'; se reinicia ', '; resets '), (r'\bse reinicia\b', 'resets'), (r'^Lo siguiente: ', 'Next: '),
    (r'^Quedan (\d+) min de enfoque\.', r'\1 min of focus left.'), (r'^Estamos creando: ', "We're building: "),
    (r'^¡Aquí estoy, (.+)!$', r"I'm here, \1!"), (r'^La última vez estábamos en: ', 'Last time we were on: '),
    (r'^¡(\d+) commits hoy! Qué día tan productivo\.', r'\1 commits today! What a productive day.'),
    (r'^¡(\d+) días seguidos creando con Claude!', r'\1 days in a row building with Claude!'),
    (r'^¿Seguimos con (.+)\? Vas por el (.+)\.$', r'Shall we continue with \1? You are on \2.'),
    (r'^¿Un capítulo de (.+)\?$', r'An episode of \1?'), (r'^¿Vemos qué hace (.+)\?$', r"Shall we see what \1 is up to?"),
    (r'^¿Y si pones (.+) y caminas un ratito\?$', r'How about playing \1 and taking a short walk?'),
    (r'^¿Qué tal si ponemos un poquito de (.+) y nos relajamos juntos\?$', r'How about a little \1 while we relax together?'),
    (r'^Poner ', 'Play '), (r'\bcapítulo (\d+)', r'episode \1'), (r'\bT(\d+) E(\d+)', r'S\1 E\2'),
    (r'^¿Quieres un cafecito (.*)\? Te lo preparo\.$', r"Want a coffee \1? I'll make it."),
    (r'^Aquí tienes tu café (.*)\. ¡Disfrútalo!$', r'Here is your coffee \1. Enjoy!'),
    (r'^Mi conexión con Claude vence (.+)\. Si se cierra, me quedo sin IA\.$', r'My connection to Claude expires \1. If it closes, I lose AI.'),
    (r'^(.+): llevas (\d+)% de tu uso de Claude\.', r"\1: you've used \2% of your Claude usage."),
    (r'(\d+) tareas? en tu lista', r'\1 task(s) on your list'), (r'^¡Encantado, (.+)!$', r'Nice to meet you, \1!'),
    (r'^¡Anotado! Café (.+), como te gusta\.$', r'Noted! Coffee \1, just how you like it.'), (r'^¡Mmm, (.+)! Qué rico\.$', r'Mmm, \1! Yummy.'),
    (r'(\d+) pedidos · (\d+) sesiones · aproximado, solo en esta PC', r'\1 requests · \2 sessions · approximate, this PC only'),
    (r'^Habilidades: ', 'Skills: '), (r'^Conexiones: ', 'Connections: '), (r'(\S+) siempre encendido: apágalo si no lo usas', r"\1 always on: turn it off if you don't use it"),
    (r'\bhoy a las?\b', 'today at'), (r'\bmañana a las?\b', 'tomorrow at'), (r'\bel lunes a las?\b', 'Monday at'),
    (r'\bel martes a las?\b', 'Tuesday at'), (r'\bel miércoles a las?\b', 'Wednesday at'), (r'\bel jueves a las?\b', 'Thursday at'),
    (r'\bel viernes a las?\b', 'Friday at'), (r'\bel sábado a las?\b', 'Saturday at'), (r'\bel domingo a las?\b', 'Sunday at'),
    (r'\bel (\d+) de (\w+) a las?\b', r'\2 \1 at'), (r' a\. m\.', ' a.m.'), (r' p\. m\.', ' p.m.'),
    (r'(\d+ h(?: \d+ min)?) de (\d+) h', r'\1 of \2 h'), (r'\bdía (\d+) de (\d+)', r'day \1 of \2'),
    (r'^Esta semana \(solo (.+)\)', r'This week (\1 only)'), (r'\bDía (\d+) de (\d+)', r'Day \1 of \2'),
    (r'^¡Buenos días', 'Good morning'), (r'^¡Buenas tardes', 'Good afternoon'), (r'^¡Buenas noches', 'Good evening'),
    (r'^¡Volviste! Retomemos', "You're back! Let's pick up"), (r'^Respira conmigo', 'Breathe with me'),
]]

def ui_language():
    """'en' o 'es': lo que elegiste en Ajustes, o el idioma de tu Windows."""
    try:
        with open(DATA, encoding='utf-8') as fh:
            pick = json.load(fh).get('settings', {}).get('lang', 'Automático')
    except (OSError, ValueError):
        pick = 'Automático'
    if pick in ('Español', 'English'):
        return 'en' if pick == 'English' else 'es'
    try:                                                    # 0x0a = español
        return 'es' if ctypes.windll.kernel32.GetUserDefaultUILanguage() & 0x3ff == 0x0a else 'en'
    except (AttributeError, OSError):
        return 'es'

def tr(s):
    """El texto en el idioma elegido. shortcut: frases nuevas sin traducir salen en español; agrégalas a EN."""
    if LANG['v'] != 'en' or not isinstance(s, str) or not s:
        return s
    if s in EN:
        return EN[s]
    lines = []
    for line in s.split('\n'):
        if line in EN:
            lines.append(EN[line]); continue
        for pat, rep in EN_PATTERNS:
            line = pat.sub(rep, line)
        lines.append(line)
    return '\n'.join(lines)

class _Label(tk.Label):                                     # cada texto de sus ventanas pasa por tr()
    def __init__(self, master=None, cnf={}, **kw):
        if 'text' in kw:
            kw['text'] = tr(kw['text'])
        super().__init__(master, cnf, **kw)

    def configure(self, cnf=None, **kw):
        if 'text' in kw:
            kw['text'] = tr(kw['text'])
        return super().configure(cnf, **kw)
    config = configure

_create_text = tk.Canvas.create_text
def _canvas_text(self, *args, **kw):
    if 'text' in kw:
        kw['text'] = tr(kw['text'])
    return _create_text(self, *args, **kw)
tk.Label, tk.Canvas.create_text = _Label, _canvas_text


# ---------- la mascota ----------
class Claudecito:
    def __init__(self):
        self.data = load()
        LANG['v'] = ui_language()
        self.root = r = tk.Tk()
        r.title('Claudecito')
        self.w, self.h = COLS * S, ROWS * S
        r.overrideredirect(True); r.attributes('-topmost', True)
        r.config(bg=KEY); r.attributes('-transparentcolor', KEY)
        self.x = r.winfo_screenwidth() - self.w - 80
        self.y = 0.0                       # aparece arriba y cae
        self.vx = self.vy = 0.0
        self.cv = tk.Canvas(r, width=self.w, height=self.h, bg=KEY, highlightthickness=0)
        self.cv.pack()
        self.bubble = self.pop = None
        self.t = self.t0 = 0               # ticks de animación / inicio de la actividad
        self.state, self.state_until = 'idle', 0
        self.activity = None               # lo que estás haciendo tú en la PC
        self.last_title = ''
        self.dir, self.blink, self.squash, self.wave_until = -1, 0, 0, 0
        self.dragging, self.perch, self.moving = False, None, False
        self.code, self.paint, self.bars = [self.code_line() for _ in range(5)], [], [5, 7, 4]
        self.sleeping = False
        self.distract = 0
        self.pomo_end = None
        self.last_remind = time.time()
        self.last_claude_cheer = 0
        self.prev_kind = ''
        self.inbox, self.ai_busy = queue.Queue(), False   # respuestas de la IA (llegan desde otro hilo)
        self.last_motivation = time.time()
        self.active_since = self.last_relax = time.time()   # para notar cuando llevas mucho sin parar
        self.switches, self.relax_until, self.cl = [], 0, None
        self.pending = None                # algo que decirte cuando lo mires
        self.heart_until, self.clicks = 0, []
        self.mouse, self.strokes, self.last_startle = (0, 0), [], 0
        self.queued = self.perm_queued = None              # lo que espera a que cierres su ventana
        self.quiet_until, self.hidden, self.stand_hwnd = 0, False, None
        self.playing, self.last_music_check = None, 0       # canción que suena ahora
        self.last_question = time.time() - ASK_EVERY + 20 * 60   # primera pregunta a los 20 min
        self.claude_busy = False
        self.doing, self.doing_t, self.perm_win, self.perm_t, self.tag = "", 0, None, 0, None
        self.auth_checked, self.chat_log, self.chat_at, self.click_job = 0, [], 0, None
        self.usage, self.usage_checked, self.usage_warned, self.usage_details = None, 0, {}, []
        try:
            if os.path.getsize(EVENTS) > 512 * 1024:        # avisos viejos ya no sirven: no dejar que crezca
                open(EVENTS, 'w').close()
            self.events_pos = os.path.getsize(EVENTS)       # avisos viejos no cuentan
        except OSError:
            self.events_pos = 0
        try:
            with open(PIDFILE, 'w') as f:
                f.write(str(os.getpid()))                    # para que el desinstalador sepa a quién cerrar
        except OSError:
            pass
        self.last_coffee = time.time()

        set_fonts(self.root)
        self.theme_now = None
        self.refresh_theme()
        self.cv.bind('<ButtonPress-1>', self.press)
        self.cv.bind('<B1-Motion>', self.drag)
        self.cv.bind('<ButtonRelease-1>', self.release)
        self.cv.bind('<Button-3>', self.menu)
        self.cv.bind('<Double-Button-1>', self.chat_click)
        self.cv.bind('<Motion>', self.stroke)            # lo acaricias pasando el mouse de lado a lado
        self.cv.bind('<Enter>', self.reveal)              # pasas el mouse: te dice lo que guardaba
        self.place()
        r.after(900, self.greet_or_remind)
        r.after(TICK, self.tick)
        r.after(1000, self.watch)
        r.mainloop()

    # ---------- dibujo ----------
    def sprite(self):
        rows = [list(r) for r in BODY]
        st, t = self.state, self.t
        for e in EYES:                                          # borra los ojos y los vuelve a poner según el ánimo
            rows[2][e] = rows[3][e] = '#'
        if self.sleeping or self.blink or st in ('meditate', 'yawn'):
            for e in EYES:
                rows[3][e] = 'K'                                # ojitos cerrados
        elif st in ('happy', 'clap', 'jump', 'pet') or self.dragging:
            for e in EYES:
                rows[2][e] = rows[3][e - 1] = rows[3][e + 1] = 'K'   # ojitos ^ ^
        elif st == 'dizzy':                                     # ojitos que dan vueltas
            for i, e in enumerate(EYES):
                k = (t // 4 + i * 2) % 4
                rows[2 + (k > 1)][e + (-1 if k in (0, 3) else 1) * (k % 2)] = 'K'
                rows[2 + (k in (1, 2))][e] = 'K'
        elif st == 'startle' or (self.vy > 3 and not self.dragging):   # ¡sorpresa! ojos grandotes
            for e in EYES:
                rows[1][e] = rows[2][e] = rows[3][e] = 'K'
            rows[5][8] = rows[5][9] = 'K'
        else:
            if st in ('idle', 'chase'):                         # mira hacia tu mouse
                dx = cursor_x() - (self.x + self.w / 2)
                look = -1 if dx < -40 else 1 if dx > 40 else 0
            elif st == 'look':                                  # mira a todos lados
                look = (-1, 0, 1, 0)[(t // 15) % 4]
            elif st == 'spin':                                  # gira mirando a un lado y otro
                look = (-1, 1)[(t // 4) % 2]
            elif st == 'cling':                                 # pegado a la pared: mira a todos lados
                look = (self.dir, 0, -self.dir, 0)[(t // 25) % 4]
            elif st == 'butterfly':                             # sigue a la mariposa con los ojos
                cx = math.cos((t - self.t0) / 7)
                look = 1 if cx > 0.3 else -1 if cx < -0.3 else 0
            elif st in ('walk', 'climb', 'ball') or st in PROPS_LEFT:
                look = self.dir
            else:
                look = 0
            for e in EYES:
                rows[2][e + look] = rows[3][e + look] = 'K'

        def arm(cols, ys):
            for y in (4, 5):
                for x in cols:
                    rows[y][x] = '.'
            for y in ys:
                for x in cols:
                    rows[y][x] = '#'
        L, R, up = (1, 2), (15, 16), (t // 4) % 2
        if (self.t < self.wave_until and st not in WORK) or st == 'wave':   # saluda con su manita
            arm(R, (0, 1) if up else (2, 3))
        if st == 'clap' and (t // 3) % 2:                       # aplaude
            arm(L, (2, 3)); arm(R, (2, 3))
        elif st == 'yawn':                                      # bosteza estirándose
            arm(L, (1, 2)); arm(R, (1, 2))
            rows[5][8] = rows[5][9] = rows[6][8] = rows[6][9] = 'K'
        elif st == 'shy':                                       # sonrojado
            rows[4][4] = rows[4][13] = 'p'
            arm(L, (5, 6)); arm(R, (5, 6))
        elif st == 'jump':
            arm(L, (1, 2)); arm(R, (1, 2))
        if st in ('code', 'write', 'design') and (t // 2) % 2:  # teclea / escribe / pinta
            arm(L, (5, 6))
        elif st == 'data':                                      # señala su gráfica
            arm(L, (4,)); rows[4][0] = '#'
        elif st == 'stretch':
            a = (0, 1) if (t // 10) % 2 else (1, 2)
            arm(L, a); arm(R, a)
        elif st in ('music', 'climb'):                          # baila / trepa con los bracitos
            a = (t // (6 if st == 'music' else 3)) % 2
            arm(L, (1, 2) if a else (4, 5)); arm(R, (4, 5) if a else (1, 2))
        elif self.vy > 3 and not self.dragging:                 # cae agitando los bracitos
            a = (t // 2) % 2
            arm(L, (0, 1) if a else (1, 2)); arm(R, (1, 2) if a else (0, 1))
        elif st == 'pet':                                       # sonrojado y feliz
            rows[4][4] = rows[4][13] = 'p'
        elif st == 'cling':                                     # se agarra con los bracitos
            arm(L, (1, 2)); arm(R, (4, 5)) if self.dir > 0 else (arm(L, (4, 5)), arm(R, (1, 2)))
        elif st in ('watch', 'coffee') and (t // 12) % 3 == 0:  # palomita / sorbito
            arm(R, (2, 3))

        if self.dragging or (self.vy > 3 and st != 'climb'):
            legs = LEGS['dangle']
        elif (self.moving and self.on_ground()) or st == 'music':
            legs = LEGS['stepA' if (t // (6 if st == 'music' else 3)) % 2 else 'stepB']
        else:
            legs = LEGS['stand']
        if st not in ('sit', 'meditate'):                       # sentadito: sin patitas
            rows += [list(l) for l in legs]
        if self.squash:                                         # aplastadito al aterrizar
            rows.pop(1)
        return rows

    def draw(self):
        rows = self.sprite()
        st, t = self.state, self.t
        c = self.cv
        c.delete('all')
        ground = self.on_ground()
        if self.moving and ground:
            bob = 3 if (t // 3) % 2 else 0                      # rebote al caminar
        elif st == 'nod' and ground:
            bob = 4 if (t // 4) % 2 else 0                      # dice que sí
        elif st == 'music' and ground:
            bob = 4 if (t // 6) % 2 else 0                      # baila
        elif st == 'pet' and ground:
            bob = 3 if (t // 4) % 2 else 0                      # se mece contento
        elif ground:
            bob = 2 if (t // (30 if self.sleeping else 18)) % 2 else 0   # respira
        else:
            bob = 0
        sway = (S if (t // 12) % 2 else -S) if st == 'music' else 0
        top = (ROWS - 1 - len(rows)) * S - bob
        ox = PX * S + sway

        def pp(x, y, col):                                      # pixel pegado a él
            c.create_rectangle(ox + x * S, top + y * S, ox + x * S + S, top + y * S + S, width=0, fill=col)

        def fp(x, y, col):                                      # pixel en el piso, a su lado
            c.create_rectangle(x * S, y * S, x * S + S, y * S + S, width=0, fill=col)

        G = ROWS - 2                                            # fila del piso (la última es la sombra)
        if ground or st in PROPS_LEFT:                          # sombrita en el piso
            sy = (ROWS - 1) * S
            if ground and st not in ('climb', 'cling'):
                c.create_oval(ox + 2 * S, sy - S // 2, ox + 16 * S, sy + S, width=0, fill='black', stipple='gray25')
            if st in PROPS_LEFT:
                c.create_oval(0, sy - S // 2, 14 * S, sy + S, width=0, fill='black', stipple='gray25')
        if st == 'code':                                        # laptop
            ly = ROWS - 1 - len(LAPTOP)
            for y, row in enumerate(LAPTOP):
                for x, ch in enumerate(row):
                    if ch != '.':
                        fp(x, ly + y, PAL[ch])
            if t % 6 == 0:
                self.code = self.code[1:] + [self.code_line()]
            for y, (i, n, col) in enumerate(self.code):
                for x in range(i, i + n):
                    fp(1 + x, ly + 1 + y, col)
        elif st == 'write':                                     # tablita con hoja
            r0 = G - 10
            for y in range(r0, G + 1):
                for x in range(3, 12):
                    fp(x, y, WOOD if x in (3, 11) or y in (r0, G) else PAPER)
            for x in (6, 7, 8):
                fp(x, r0, '#99a0ac')
            n = ((t - self.t0) // 3) % 24
            for i in range(min(n, 20)):
                k, j = divmod(i, 5)
                fp(5 + j, r0 + 2 + 2 * k, '#4a4f5c')
            k, j = divmod(min(n, 19), 5)
            fp(6 + j, r0 + 1 + 2 * k, '#f2c94c'); fp(7 + j, r0 + 2 * k, '#f2c94c')   # lápiz
        elif st == 'design':                                    # caballete y cuadro
            r0 = G - 11
            for y in range(r0, r0 + 9):
                for x in range(1, 12):
                    fp(x, y, WOOD if x in (1, 11) or y in (r0, r0 + 8) else PAPER)
            for y in range(r0 + 9, G + 1):
                fp(3, y, WOOD); fp(9, y, WOOD)
            if t % 6 == 0:
                self.paint = [] if len(self.paint) > 45 else self.paint + [
                    (random.randint(2, 10), random.randint(r0 + 1, r0 + 7), random.choice(CODE_COLORS + (ORANGE,)))]
            for x, y, col in self.paint:
                fp(x, y, col)
            by = r0 + 4 + (t // 2) % 2
            fp(13, by, WOOD); fp(12, by, self.paint[-1][2] if self.paint else ORANGE)   # pincel
        elif st == 'data':                                      # gráfica de barras
            for x in range(2, 13):
                fp(x, G, SOFT)
            for y in range(G - 9, G):
                fp(2, y, SOFT)
            if t - self.t0 > 120:
                self.bars, self.t0 = [random.randint(3, 8) for _ in range(3)], t
            for i, h in enumerate(self.bars):
                for y in range(min(h, (t - self.t0) // 4)):
                    fp(4 + 3 * i, G - 1 - y, CODE_COLORS[i]); fp(5 + 3 * i, G - 1 - y, CODE_COLORS[i])

        for y, row in enumerate(rows):
            for x, ch in enumerate(row):
                if ch != '.':
                    pp(x, y, PAL[ch])

        if st == 'read':                                        # libro abierto en las manos
            for y in range(4, 8):
                for x in range(4, 15):
                    pp(x, y, PAPER if y < 7 and x not in (4, 9, 14) else WOOD)
            line = 5 if (t // 50) % 2 else 6                    # va pasando las líneas
            for x in (5, 6, 7, 10, 11, 12):
                pp(x, line, '#c8c2b4')
        elif st == 'chat':                                      # celular y "escribiendo…"
            for y in range(4, 8):
                for x in range(8, 11):
                    pp(x, y, '#9fd3ff' if x == 9 and y in (5, 6) else '#2b2f38')
            for x in range(18, 25):
                for y in (-3, -2, -1):
                    pp(x, y, 'white')
            for i, x in enumerate((19, 21, 23)):
                pp(x, -2, INK if (t // 5) % 3 == i else '#c8c2b4')
        elif st == 'watch':                                     # palomitas
            for y in range(5, 9):
                for x in range(12, 17):
                    pp(x, y, '#f7e7a1' if y == 5 else '#e5534b' if x % 2 else 'white')
            pp(13, 4, '#f7e7a1'); pp(15, 4, '#f7e7a1')
        elif st == 'coffee':                                    # cafecito
            my = 2 if (t // 12) % 3 == 0 else 4
            for x in (16, 17):
                pp(x, my, '#6b4226'); pp(x, my + 1, 'white')     # taza con café
            pp(18, my + 1, '#c8c2b4')
            pp(16 + (t // 6) % 2, my - 1 - (t // 12) % 2, '#b8b2a4')
        elif st == 'think':                                     # globito de pensamiento
            for i, (dx, dy, r) in enumerate(((17, 0, 1.5), (19, -2, 2.5), (22, -4, 3.5))):
                if (t // 6) % 4 > i:
                    c.create_oval(ox + dx * S - r, top + dy * S - r, ox + dx * S + r, top + dy * S + r, width=0, fill=SOFT)
        elif st == 'meditate':                                  # aura tranquila que respira
            k = abs((t % 80) - 40) / 40
            for x in (-1, 18):
                c.create_oval(ox + x * S, top + (2 + 3 * k) * S, ox + x * S + S, top + (3 + 3 * k) * S, width=0, fill='#f3d9cc')
        elif st == 'music':                                     # notitas
            for i, note in enumerate('♪♫'):
                ph = (t + i * 25) % 50
                ny = top - ph * 0.8
                if ny > 4:
                    c.create_text(ox + (20 if i else -3) * S, ny, text=note, fill=ORANGE, font=('Segoe UI Symbol', 11))

        elif st == 'dizzy':                                     # estrellitas girando sobre su cabeza
            for i in range(3):
                a = t / 5 + i * 2.1
                c.create_text(ox + (9 + 7 * math.cos(a)) * S, max(6, top - 3 + 3 * math.sin(a)), text='✦',
                              fill='#f2c94c', font=('Segoe UI Symbol', 8))
        elif st == 'startle':                                   # ¡!
            c.create_text(ox + 9 * S, max(7, top - 8), text='!', fill=ORANGE, font=(SANS, 12, 'bold'))
        elif st == 'butterfly':                                 # mariposita que vuela a su alrededor
            a = (t - self.t0) / 7
            bx, by = ox + (9 + 12 * math.cos(a)) * S, max(3, top - 2 * S + 2 * S * math.sin(2 * a))
            w = 3 if (t // 2) % 2 else 1                        # aletea
            for dx in (-w - 3, w):
                c.create_rectangle(bx + dx, by, bx + dx + 3, by + w + 2, width=0, fill='#9fd3ff')
            c.create_rectangle(bx - 1, by, bx + 1, by + 5, width=0, fill=INK)
        elif st == 'ball':                                      # su pelotita, rodando delante de él
            col = PX + (18 if self.dir > 0 else -3)
            spin = (t // 3) % 2
            for dx, dy in ((0, 0), (1, 0), (0, 1), (1, 1)):
                fp(col + dx, G - 1 + dy - (1 if (t // 6) % 3 == 0 else 0), ORANGE if (dx + dy + spin) % 2 else 'white')

        self.draw_outfit(pp, st)

        if t < self.heart_until:                                # corazoncito que sube
            hy0 = max(0, top + 8 - (50 - (self.heart_until - t)) * 0.6)   # sube desde su cabeza
            for y, row in enumerate(HEART):
                for x, ch in enumerate(row):
                    if ch != '.':
                        hx, hy = ox + 18 * S + x * 3, hy0 + y * 3
                        c.create_rectangle(hx, hy, hx + 3, hy + 3, width=0, fill=PAL['p'])
        if self.pending and not self.sleeping:                  # tiene algo que decirte: globito sobre su cabeza
            by = top - 22 - (2 if (t // 8) % 2 else 0)
            bx = ox + 16 * S
            round_rect(c, bx, by, bx + 26, by + 18, 7, fill=SURFACE, outline=LINE)
            c.create_polygon(bx + 5, by + 17, bx + 11, by + 17, bx + 3, by + 23, fill=SURFACE, outline=LINE)
            c.create_line(bx + 6, by + 17, bx + 10, by + 17, fill=SURFACE, width=2)
            c.create_text(bx + 13, by + 8, text=self.pending[1], fill=ORANGE, font=('Segoe UI Symbol', 9, 'bold'))
        if self.sleeping:
            z = (t // 15) % 3
            c.create_text(ox + 18 * S + z * 3, top - 4 - z * 4, text='zZz'[z], fill=INK, font=(SANS, 8 + z * 2, 'bold'))
        elif self.pomo_end:                                     # barrita del pomodoro sobre la cabeza
            left = max(0.0, (self.pomo_end - time.time()) / POMODORO)
            x1, x2 = ox + 4 * S, ox + 14 * S
            c.create_rectangle(x1, top - 8, x2, top - 4, width=0, fill='#f3d9cc')
            c.create_rectangle(x1, top - 8, x1 + (x2 - x1) * left, top - 4, width=0, fill='#e5534b')

    def draw_outfit(self, pp, st):
        """Ropita: gorrito en diciembre, audífonos con tu música, o lo que elijas en Ajustes."""
        o = self.opt('outfit')
        if o == 'Automática':
            o = ('Gorrito' if datetime.date.today().month == 12 else
                 'Audífonos' if self.playing or st == 'music' else 'Ninguna')
        if self.sleeping and o == 'Lentes':
            return
        if o == 'Gorrito':                                      # gorrito navideño
            for y, (a, b) in enumerate(((11, 13), (8, 13), (5, 12))):   # cono que se dobla hacia un lado
                for x in range(a, b + 1):
                    pp(x, y - 4, '#d9363e' if x > a else '#b02a31')
            for x in range(3, 15):                              # borde blanco
                pp(x, -1, '#ece6da')
            pp(14, -5, '#ece6da'); pp(15, -5, '#ece6da'); pp(14, -4, '#ece6da')   # pompón
        elif o == 'Audífonos':
            for x in range(4, 14):
                pp(x, -1, '#2b2f38')
            pp(3, 0, '#2b2f38'); pp(14, 0, '#2b2f38')
            for y in (1, 2, 3):
                pp(2, y, '#2b2f38'); pp(15, y, '#2b2f38')
            pp(2, 2, ORANGE); pp(15, 2, ORANGE)
        elif o == 'Lentes':
            for x in (4, 5, 6, 11, 12, 13):
                pp(x, 2, '#1f1a17'); pp(x, 3, '#1f1a17')
            for x in (7, 8, 9, 10):
                pp(x, 2, '#1f1a17')
            pp(5, 2, '#6b7280'); pp(12, 2, '#6b7280')           # brillito

    @staticmethod
    def code_line():
        indent = random.choice((0, 0, 1, 2))
        return indent, random.randint(1, 9 - indent), random.choice(CODE_COLORS)

    def place(self):
        self.root.geometry(f'{self.w}x{self.h}+{int(self.x)}+{int(self.y)}')
        m = self.mon()
        if self.pop and getattr(self.pop, 'tail', None) and self.pop.at != (self.x, self.y):
            try:
                self.place_popup(self.pop)
            except tk.TclError:
                pass
        if self.perm_win:
            pw, ph = self.perm_win.winfo_reqwidth(), self.perm_win.winfo_reqheight()
            self.perm_win.geometry(f'+{min(max(m.left, int(self.x + self.w / 2 - pw / 2)), m.right - pw)}'
                                   f'+{max(0, int(self.y + (ROWS - 12) * S - ph))}')
        if self.tag:
            tw, th = self.tag.winfo_reqwidth(), self.tag.winfo_reqheight()
            lift = 26 if self.pending else 0                    # no tapa el globito de "tengo algo que decirte"
            self.tag.geometry(f'+{min(max(m.left, int(self.x + self.w / 2 - tw / 2)), m.right - tw)}'
                              f'+{max(0, int(self.y + (ROWS - 12) * S - th - 4 - lift))}')
        if self.bubble:
            bw, bh = self.bubble.winfo_reqwidth(), self.bubble.winfo_reqheight()
            cx = self.x + self.w / 2
            bx = min(max(m.left, int(cx - bw / 2)), m.right - bw)
            self.bubble.geometry(f'+{bx}+{max(0, int(self.y + (ROWS - 12) * S - bh))}')
            tail = getattr(self.bubble, 'tail', None)
            if tail:                                            # el piquito siempre lo señala, aunque el globo choque con el borde
                poly, seam, w, h, k = tail
                tx = min(max(cx - bx, 22), w - 22)
                self.bubble.c.coords(poly, tx - 8, h - 1, tx + 8, h - 1, tx, h + k)
                self.bubble.c.coords(seam, tx - 7, h - 1, tx + 7, h - 1)

    # ---------- física: camina sobre la barra de tareas y encima de tus ventanas ----------
    def floor(self):
        return self.mon().bottom - self.h + S                   # la fila de sombra queda bajo sus pies

    def ground(self):
        g = self.floor()
        fg = foreground_rect()
        if fg != 'mine':
            self.perch = fg
        p, cx = self.perch, self.x + self.w / 2
        if p and p.left < cx < p.right and self.y + self.h - S <= p.top + 2:
            g = min(g, p.top - self.h + S)
        if self.stand_hwnd:                                     # está encima de una ventana a la que trepó
            r = window_rect(self.stand_hwnd)
            if r and r.left < cx < r.right and self.y + self.h - S <= r.top + 2:
                g = min(g, r.top - self.h + S)
            else:
                self.stand_hwnd = None                          # se bajó o la ventana se fue: cae
        return g

    def on_ground(self):
        return self.vy == 0 and not self.dragging

    def tick(self):
        self.t += 1
        self.moving = False
        if not self.dragging and self.state in ('climb', 'cling'):
            self.climb_step()
            self.place()
        elif not self.dragging:
            g = self.ground()
            if self.y < g or self.vy < 0:                       # en el aire
                self.vy += GRAVITY
                self.y += self.vy
                self.x += self.vx
                if self.y >= g:
                    self.y = g
                    if self.vy > 8:
                        self.squash = 3
                    if self.vy > 15 and self.state not in ('climb', 'cling'):   # caída grande: queda mareado
                        self.start('dizzy', 70)
                    self.vy = self.vx = 0
            else:
                self.y, self.vy = g, 0
                self.startle_check()
                self.think()
            left, right = virtual_screen()                      # todos tus monitores
            if not left <= self.x <= right - self.w:            # rebota en los bordes
                self.x = min(max(self.x, left), right - self.w)
                self.dir, self.vx = -self.dir, -self.vx
            self.place()
        if (self.queued or self.perm_queued) and self.t % 10 == 0:
            self.flush_queue()
        self.squash = max(0, self.squash - 1)
        self.blink = 3 if random.random() < 0.012 else max(0, self.blink - 1)
        self.draw()
        self.root.after(TICK, self.tick)

    def walk(self, direction):
        self.dir, self.moving = direction, True
        self.x += 2.5 * direction

    def start(self, state, ticks):
        self.state, self.state_until, self.t0 = state, self.t + ticks, self.t
        if state in PROPS_LEFT:
            self.dir = -1                                       # sus cosas van a su izquierda
        self.paint = []

    def think(self):
        """Elige qué hacer: a veces lo mismo que tú, a veces lo que quiera."""
        if self.sleeping:
            return
        if time.time() < self.quiet_until:                      # no molestar: sentadito y quieto
            if self.state != 'sit':
                self.start('sit', 999999)
            return
        if self.perm_win or self.pop:                           # se queda quieto mientras te muestra algo
            if self.t >= self.state_until:
                self.start(random.choice(('wave', 'idle', 'idle')) if self.perm_win else 'idle', 40)
            return
        if self.t >= self.state_until:
            opts = {'idle': 2, 'walk': 3, 'sit': 1, 'look': 0.8, 'stretch': 0.6, 'coffee': 0.7, **GESTURES}
            if datetime.datetime.now().hour >= 22:
                opts['yawn'] = 1.5                              # de noche bosteza más
            mx, my = cursor_pos()
            if abs(mx - self.x - self.w / 2) < 500 and abs(my - self.y) < 300:
                opts['chase'] = 1.2 if self.opt('chase') == 'Sí' else 0   # tu mouse anda cerca: va a verlo
            opts['ball'] = 0.6
            act = self.activity or ('code' if self.pomo_end else None)
            if act:
                opts[act] = 6
            elif self.playing:
                opts['music'] = 3                               # suena tu música: le dan ganas de bailar
            plan = self.climb_plan()
            if plan:                                            # hay una pared a la que trepar
                opts['climb'] = 2.5 if self.opt('climb') == 'Sí' else 0
            k = {'Poco': 0.35, 'Mucho': 1.8}.get(self.opt('move'), 1)   # cuánto se mueve
            for m in ('walk', 'climb', 'ball', 'chase', 'butterfly'):
                if m in opts:
                    opts[m] *= k
            st = random.choices(list(opts), list(opts.values()))[0]
            self.dir = random.choice((-1, 1))
            self.start(st, random.randint(200, 600) if st in WORK else 600 if st == 'climb'
                       else 90 if st == 'butterfly' else random.randint(80, 160) if st in ('chase', 'ball')
                       else random.randint(40, 70) if st in GESTURES else random.randint(40, 140))
            if st == 'climb':
                self.cl = plan
                self.state_until = self.t + 3000
        if self.state in ('walk', 'ball'):
            self.walk(self.dir)
        elif self.state == 'chase':                             # camina hasta quedar bajo tu mouse
            dx = cursor_x() - (self.x + self.w / 2)
            if abs(dx) > 24:
                self.walk(1 if dx > 0 else -1)
            elif random.random() < 0.02:                        # y salta a atraparlo
                self.vy, self.vx = -7, 0
        elif self.state == 'butterfly' and self.state_until - self.t == 14:
            self.vy, self.vx = -8, 0                            # ¡intenta atrapar la mariposa!
        if self.state == 'jump':                                # salta de alegría en su sitio
            self.vy, self.vx = -8, 0
        if self.pending and self.t % 160 == 0:                  # te hace señas para que lo mires
            self.wave_until = self.t + 30
        if self.state in ('idle', 'walk') and random.random() < 0.004:   # saltito de vez en cuando
            self.hop()

    def startle_check(self):
        """Si pasas el mouse muy rápido junto a él, se asusta de un saltito."""
        mx, my = cursor_pos()
        speed = abs(mx - self.mouse[0]) + abs(my - self.mouse[1])
        self.mouse = (mx, my)
        near = abs(mx - self.x - self.w / 2) < 110 and abs(my - self.y - self.h / 2) < 90
        if (speed > 120 and near and time.time() - self.last_startle > 20 and not self.sleeping and self.opt('chase') == 'Sí'
                and self.state in ('idle', 'walk', 'sit', 'look', 'chase', 'ball')):
            self.last_startle = time.time()
            self.start('startle', 24)
            self.vy, self.vx = -6, 0

    def stroke(self, e):
        """Pasar el mouse de un lado a otro sobre él es acariciarlo."""
        if self.dragging or self.sleeping or self.state in WORK | {'climb', 'cling', 'pet'}:
            return
        d = e.x_root - getattr(self, 'stroke_x', e.x_root)
        if not hasattr(self, 'stroke_x'):
            self.stroke_x = e.x_root
        if abs(d) < 4:
            return
        self.stroke_x, way = e.x_root, 1 if d > 0 else -1
        now = time.time()
        if way != getattr(self, 'stroke_way', way):            # cambió de dirección: una caricia
            self.strokes = [x for x in self.strokes if now - x < 1.5] + [now]
        self.stroke_way = way
        if len(self.strokes) >= 4:
            self.strokes = []
            self.start('pet', 80)
            self.heart_until = self.t + 50

    def climb_plan(self):
        """Adónde trepar como arañita: un costado de cualquier ventana que se vea, o el borde de la pantalla."""
        wa, cx, floor = self.mon(), self.x + self.w / 2, self.floor()
        on_floor = abs(self.y - floor) <= 2
        stand = window_rect(self.stand_hwnd)
        p, hwnd = (stand, self.stand_hwnd) if stand else (self.perch, user32.GetForegroundWindow())
        on_top = p and abs(self.y - (p.top - self.h + S)) <= 2 and p.left < cx < p.right
        walls = []                                              # (x donde se pega, hacia dónde mira, cima, ventana)
        wins = [(hwnd, p)] if on_top else [(h, r) for h, r in visible_windows() if abs(cx - (r.left + r.right) / 2) < 900] if on_floor else []
        for h, r in wins:
            if r.top < wa.top + 120 or r.top > floor:
                continue
            for sd in (-1, 1):                                  # por fuera de la ventana, mirando a la pared
                tx = (r.left if sd < 0 else r.right) + sd * 8 * S - self.w / 2
                if wa.left <= tx <= wa.right - self.w:
                    walls.append((tx, -sd, r.top - self.h + S, (h, r)))
        if on_floor:                                            # los bordes del monitor
            walls += [(wa.left - 3 * S, -1, wa.top + self.h, None), (wa.right - self.w + 3 * S, 1, wa.top + self.h, None)]
        if not walls:
            return None
        tx, face, top, win = random.choices(walls, [1 / (60 + abs(cx - w[0])) for w in walls])[0]   # mejor lo cercano
        hi, lo = top + self.h * 0.6, floor - self.h * 0.6
        plan = dict(x=tx, face=face, top=top, win=bool(win), hwnd=win and win[0], rect=win and win[1])
        if on_top:                                              # está encima: baja por el costado
            plan['goal'] = random.uniform(hi, lo) if lo > hi else floor
        else:
            plan['goal'] = top if win and random.random() < 0.3 else random.uniform(hi, lo) if lo > hi else top
        return plan

    def climb_step(self):
        """Camina hasta la pared, trepa como arañita, se queda pegado un rato y decide: más arriba, abajo o salta."""
        c = self.cl
        fg = foreground_rect()
        if fg != 'mine':
            self.perch = fg
        p = c and c['hwnd'] and window_rect(c['hwnd'])
        moved = c and c['rect'] and (not p or abs(p.left - c['rect'].left) + abs(p.top - c['rect'].top)
                                       + abs(p.right - c['rect'].right) > 6)
        if not c or moved or self.t >= self.state_until + 3000:  # la ventana se movió o se fue: se suelta y cae
            self.cl = None
            self.start('idle', 30)
            self.vy = 0.1
            return
        floor = self.floor()
        if abs(self.x - c['x']) > 3 and self.state == 'climb' and (abs(self.y - floor) <= 2 or abs(self.y - c['top']) <= 2):
            self.walk(1 if c['x'] > self.x else -1)            # todavía va caminando hacia la pared
            return
        self.x, self.dir = c['x'], c['face']
        if self.state == 'cling':                               # pegadito a la pared, mirando alrededor
            if self.t < self.state_until:
                return
            r, hi, lo = random.random(), c['top'] + self.h * 0.6, floor - self.h * 0.6
            if r < 0.3 and self.y - hi > 20:                    # sube un poco más
                c['goal'] = random.uniform(hi, self.y - 10)
            elif r < 0.5 and c['win']:                          # hasta arriba de la ventana
                c['goal'] = c['top']
            elif r < 0.7 and lo - self.y > 20:                  # baja un poco
                c['goal'] = random.uniform(self.y + 10, lo)
            elif r < 0.85:                                      # baja hasta el piso
                c['goal'] = floor
            else:                                               # se suelta de un saltito
                self.cl = None
                self.start('happy', 20)
                self.vx, self.vy = -c['face'] * random.uniform(1.5, 3), -4
                return
            self.start('climb', 3000)
            return
        self.moving = True
        step = 2 if c['goal'] < self.y else 3                  # baja más rápido que sube
        self.y += max(-step, min(step, c['goal'] - self.y))
        if abs(self.y - c['goal']) > 0.5:
            return
        if c['goal'] == c['top'] and c['win']:                  # llegó arriba: se sube encima
            self.x -= -c['face'] * 14 * S
            self.stand_hwnd = c['hwnd']
            self.cl = None
            self.start('happy', 25)
        elif c['goal'] >= floor - 1:                            # llegó al piso
            self.cl = None
            self.start('idle', 30)
        else:
            self.start('cling', random.randint(80, 320))

    def hop(self, power=9):
        self.vy, self.vx = -power, random.choice((-1, 1)) * random.uniform(0.5, 2.5)

    def go_work(self):
        self.wake()
        self.start('code', 1200)
        self.say('¡A programar!', 3)

    # ---------- mouse ----------
    def press(self, e):
        self.drag_from = (e.x_root, e.y_root, self.x, self.y)
        self.last_drag = (e.x_root, e.y_root)
        self.moved = False

    def drag(self, e):
        fx, fy, ox, oy = self.drag_from
        if abs(e.x_root - fx) + abs(e.y_root - fy) > 4:
            self.moved = self.dragging = True
            self.vx, self.vy = (e.x_root - self.last_drag[0]) * 0.5, 0
            self.last_drag = (e.x_root, e.y_root)
            self.x, self.y = ox + e.x_root - fx, oy + e.y_root - fy
            self.place()

    def release(self, _):
        if self.dragging:                                       # lo sueltas: cae (o sale lanzado)
            self.dragging = False
            self.cl = None
            self.start('idle', 40)
            self.vy = -0.1
            self.vx = max(-15, min(15, self.vx))
        else:
            self.wake()
            self.clicks = [x for x in self.clicks if time.time() - x < 2] + [time.time()]
            if len(self.clicks) >= 3:                           # muchos clics: se sonroja
                self.clicks = []
                self.start('shy', 60)
                self.say('¡Ay, me da cosquillas!', 3)
                if self.click_job:
                    self.root.after_cancel(self.click_job); self.click_job = None
            elif time.time() - self.chat_at > 0.6:              # espera un poquito: puede ser doble clic
                self.click_job = self.root.after(280, self.single_click)

    def single_click(self):
        """Un toquecito: te dice lo que guardaba o, si no, reacciona distinto cada vez y te da UNA cosa útil."""
        self.click_job = None
        if self.reveal():
            return
        if self.state not in ('climb', 'cling'):                # colgado de la pared no se suelta por un clic
            moves = [m for m in ('jump', 'spin', 'nod', 'shy', 'happy') if m != getattr(self, 'last_move', '')]
            self.last_move = random.choice(moves)
            self.start(self.last_move, 30)
            if self.last_move == 'jump':
                self.hop(9)
        if random.random() < 0.3:
            self.heart_until = self.t + 50
        lines = self.click_lines()
        text = next((x for x in lines if x != getattr(self, 'last_click_text', '')), lines[0])
        self.last_click_text = text
        self.say(text, 3)

    def click_lines(self):
        """Lo más útil ahora, en orden: lo que hace Claude, tu uso si va alto, tu siguiente tarea, qué creas."""
        out = []
        if self.claude_busy and self.doing and time.time() - self.doing_t < 120:
            out.append(f'Claude está {self.doing}.')
        high = next((u for u in self.usage or [] if u['pct'] >= 70), None)
        if high:
            out.append(f'Vas en {high["pct"]}% de {high["name"].lower()}; se reinicia {high["resets"]}'
                       if high.get('resets') else f'Vas en {high["pct"]}% de {high["name"].lower()}.')
        if self.data['tasks']:
            out.append(f'Lo siguiente: {short(self.data["tasks"][0], 50)}')
        if self.pomo_end:
            out.append(f'Quedan {int((self.pomo_end - time.time()) // 60) + 1} min de enfoque.')
        s = latest_session()
        if s:
            out.append(f'Estamos creando: {short(s["first"], 50)}')
        name = self.profile().get('name')
        out += [f'¡Aquí estoy{", " + name if name else ""}!', '¡Hola! ¿Me das una tarea? Clic derecho.',
                'Me alegra acompañarte.']
        return out

    def chat_click(self, _):
        if self.click_job:
            self.root.after_cancel(self.click_job); self.click_job = None
        self.clicks = []
        self.chat()

    # ---------- menú ----------
    def close_pop(self):
        if self.pop:
            self.pop.destroy(); self.pop = None

    def menu(self, e):
        self.close_pop()
        m = self.pop = popup(self.root)
        m.configure(highlightthickness=1, highlightbackground=LINE)
        status = 'Durmiendo' if self.sleeping else LABELS.get(self.state, 'Paseando')
        if self.claude_busy and self.doing and not self.sleeping:
            status = f'Claude está {self.doing}'
        if self.playing:
            status += f'  ·  ♪ {short(self.playing, 28)}'
        spark_header(m, 'Claudecito', status)
        n, left = len(self.data['tasks']), self.pomo_end and int((self.pomo_end - time.time()) // 60) + 1
        startup_on = os.path.exists(STARTUP)
        items = [('\uE81C', '¿En qué íbamos?', '', lambda: self.say(self.reminder())),
                 ('\uE8BD', 'Hablar', '', self.chat),
                 ('\uE9D5', 'Tus tareas', str(n) if n else '', self.tasks_window),
                 ('\uE706', 'Plan de hoy', '', self.greet),
                 ('\uE9D2', 'Tu uso de Claude', f'{self.usage[0]["pct"]}%' if self.usage else '', self.usage_window),
                 'Cuidarte',
                 ('\uE708', 'Relajarme un rato', '', self.offer_relax),
                 ('\uE916', 'Parar el enfoque' if left else 'Enfoque de 25 min', f'{left} min' if left else '', self.toggle_pomodoro),
                 None,
                 ('\uE708' if self.quiet_until > time.time() else '\uE7ED',
                  'Volver a molestar' if self.quiet_until > time.time() else 'No molestar',
                  f'{int((self.quiet_until - time.time()) // 60) + 1} min' if self.quiet_until > time.time() else '', self.toggle_quiet),
                 None,
                 ('\uE77B', 'Lo que sé de ti', '', self.about_you_window),
                 ('\uE8B7', 'Abrir la carpeta del proyecto', '', self.open_project),
                 ('\uE790', 'Tema', THEME_NAMES[self.data.get('theme', 'auto')], self.cycle_theme),
                 ('\uE713', 'Ajustes', '', self.settings_window),
                 ('\uE73A' if startup_on else '\uE739', 'Iniciar con Windows', '', self.toggle_startup),
                 None,
                 ('\uE711', 'Cerrar Claudecito', '', self.root.destroy)]
        for it in items:
            if it is None or isinstance(it, str):
                tk.Frame(m, bg=LINE, height=1).pack(fill='x', padx=12, pady=(6, 4))
                if it:
                    tk.Label(m, text=it, bg=SURFACE, fg=SOFT, font=(SANS, 9)).pack(anchor='w', padx=18, pady=(2, 0))
                continue
            icon, label, extra, cmd = it
            row = tk.Frame(m, bg=SURFACE, cursor='hand2'); row.pack(fill='x', padx=6)
            ws = [tk.Label(row, text=icon, width=2, bg=SURFACE, fg=SOFT, font=(ICONS, 11)),
                  tk.Label(row, text=label, bg=SURFACE, fg=INK, font=(SANS, 10), anchor='w')]
            ws[0].pack(side='left', padx=(8, 6), pady=6); ws[1].pack(side='left', fill='x', expand=True, padx=(0, 10))
            if extra:
                ws.append(tk.Label(row, text=extra, bg=SURFACE, fg=SOFT, font=(SANS, 9)))
                ws[-1].pack(side='right', padx=(0, 12))
            for wdg in [row] + ws:
                wdg.bind('<Enter>', lambda _, ws=[row] + ws: [x.config(bg=HOVER) for x in ws])
                wdg.bind('<Leave>', lambda _, ws=[row] + ws: [x.config(bg=SURFACE) for x in ws])
                wdg.bind('<Button-1>', lambda _, cmd=cmd: (self.close_pop(), cmd()))
        tk.Frame(m, bg=SURFACE, height=8, width=250).pack()
        self.place_popup(m)
        m.focus_force()
        m.bind('<FocusOut>', lambda _: self.close_pop())
        m.bind('<Escape>', lambda _: self.close_pop())

    # ---------- globo de texto ----------
    def say(self, text, secs=None, title=''):
        """Le habla: globito corto que se escribe letra a letra, aparece suave y se va solo."""
        if self.perm_win:                                       # el permiso de Claude va primero
            return
        if self.pop_open() or self.hidden:                      # no tapa tu ventana ni tu juego: te lo dice después
            self.queued = (text, secs, title, time.time())
            return
        if time.time() < self.quiet_until:                      # modo no molestar
            return
        text, title = tr(text), tr(title)
        self.pending = None
        self.wave_until = self.t + 40
        if self.bubble:
            self.bubble.destroy()
        if self.tag:                                            # el globo va donde estaba la etiquetita
            self.tag.destroy(); self.tag = None
        b = self.bubble = tk.Toplevel(self.root)
        b.overrideredirect(True); b.attributes('-topmost', True)
        b.config(bg=KEY); b.attributes('-transparentcolor', KEY)
        c = tk.Canvas(b, bg=KEY, highlightthickness=0, cursor='hand2'); c.pack()
        padx, pady, tail, r = 16, 11, 9, 16
        y, tt = pady, None
        if title:
            tt = c.create_text(padx + 17, y, text=title, anchor='nw', font=(SANS_B, 9), fill=INK)
            y = c.bbox(tt)[3] + 3
        body = c.create_text(padx, y, text=text, anchor='nw', width=240, font=(SERIF, 12), fill=INK)
        bw = max(c.bbox(body)[2], c.bbox(tt)[2] if tt else 0) + padx
        bh = c.bbox(body)[3] + pady
        c.config(width=bw + 3, height=bh + tail + 3)
        round_rect(c, 2, 3, bw + 2, bh + 3, r, fill=SHADOW)                       # sombra suave
        round_rect(c, 0, 0, bw, bh, r, fill=SURFACE, outline=LINE)
        poly = c.create_polygon(bw / 2 - 8, bh - 1, bw / 2 + 8, bh - 1, bw / 2, bh + tail, fill=SURFACE, outline=LINE)
        seam = c.create_line(bw / 2 - 7, bh - 1, bw / 2 + 7, bh - 1, fill=SURFACE, width=2)  # une el piquito al globo
        b.c, b.tail = c, (poly, seam, bw, bh, tail)
        c.tag_raise(body)
        if tt:
            c.tag_raise(tt)
            draw_spark(c, padx + 6, (c.bbox(tt)[1] + c.bbox(tt)[3]) / 2, 6)
        c.bind('<Button-1>', lambda _: self.hush(b))
        self.place()

        def write(i=0, a=0.0):                                  # aparece suave y escribe como si hablara
            if self.bubble is not b:
                return
            try:
                b.attributes('-alpha', min(1.0, a))
            except tk.TclError:
                pass
            c.itemconfig(body, text=text[:i])
            if i < len(text):
                b.after(16, write, i + 2, a + 0.2)
        write()
        secs = secs or min(9, 3 + len(text) / 20)              # más texto, un poco más de tiempo
        self.root.after(int(secs * 1000 + len(text) * 8), lambda: self.hush(b))

    def opt(self, key):
        return self.data.get('settings', {}).get(key) or next(o for k, _, o in PREFS if k == key)[0]

    def quiet(self):
        return time.time() < self.quiet_until or self.hidden

    def mon(self):
        """El área útil del monitor donde está él (sin la barra de tareas)."""
        return monitor_info(self.x + self.w / 2, self.y + self.h / 2).rcWork

    def chime(self):
        """Un sonidito suave, solo si lo activaste en Ajustes."""
        if self.opt('sounds') == 'Sí':
            try:
                import winsound
                winsound.PlaySound('SystemAsterisk', winsound.SND_ALIAS | winsound.SND_ASYNC)
            except (ImportError, RuntimeError):
                pass

    def toggle_quiet(self):
        if self.quiet_until > time.time():
            self.quiet_until = 0
            self.say('¡Volví! Te hago compañía otra vez.', 3)
        else:
            self.choice('No molestar', '¿Cuánto tiempo te dejo tranquilo?', 'Los permisos de Claude sí te los muestro.',
                        [(name, lambda m=m, name=name: self.quiet_for(m, name)) for name, m in QUIET_TIMES])

    def quiet_for(self, mins, name):
        self.say(f'Shh… no te molesto por {name}.', 3)          # say antes: en silencio ya no hablaría
        self.quiet_until = time.time() + mins * 60
        self.start('sit', 999999)

    def settings_window(self):
        self.close_pop()
        win = self.pop = popup(self.root)
        win.configure(highlightthickness=1, highlightbackground=LINE)
        spark_header(win, 'Ajustes', 'Haz clic en una opción para cambiarla')
        tk.Frame(win, bg=SURFACE, height=6).pack()
        for key, name, options in PREFS:
            row = tk.Frame(win, bg=SURFACE, cursor='hand2'); row.pack(fill='x', padx=6)
            ws = [tk.Label(row, text=name, bg=SURFACE, fg=INK, font=(SANS, 10), anchor='w'),
                  tk.Label(row, text=self.opt(key), bg=SURFACE, fg=SOFT, font=(SANS, 10))]
            ws[0].pack(side='left', fill='x', expand=True, padx=(12, 10), pady=7); ws[1].pack(side='right', padx=(0, 12))

            def change(_, key=key, options=options):
                cur = options.index(self.opt(key))
                self.data.setdefault('settings', {})[key] = options[(cur + 1) % len(options)]
                save(self.data)
                LANG['v'] = ui_language()
                self.settings_window()                          # se vuelve a dibujar con el cambio
                if key == 'sounds':
                    self.chime()
            for wdg in [row] + ws:
                wdg.bind('<Enter>', lambda _, ws=[row] + ws: [x.config(bg=HOVER) for x in ws])
                wdg.bind('<Leave>', lambda _, ws=[row] + ws: [x.config(bg=SURFACE) for x in ws])
                wdg.bind('<Button-1>', change)
        row = tk.Frame(win, bg=SURFACE); row.pack(fill='x', padx=16, pady=(12, 14))
        pill(row, 'Listo', self.close_pop, 'primary').pack(side='right')
        tk.Frame(win, bg=SURFACE, width=300).pack()
        win.bind('<Escape>', lambda _: self.close_pop())
        self.place_popup(win)
        win.focus_force()

    def achievement(self, text):
        """Un logro: aplaude, corazón y un globito de festejo."""
        self.start('clap', 50); self.heart_until = self.t + 60
        self.chime()
        self.say(text, 5, title='¡Logro!')

    def count_commit(self):
        st = self.data.setdefault('stats', {})
        if st.get('date') != today():
            st.update(date=today(), commits=0)
        st['commits'] += 1
        save(self.data)
        if st['commits'] in (5, 10, 20):
            self.achievement(f'¡{st["commits"]} commits hoy! Qué día tan productivo.')
            return True
        return False

    def count_day(self):
        """Días seguidos programando con Claude: festeja a los 3, 7, 14 y 30."""
        st = self.data.setdefault('stats', {})
        days = st.setdefault('days', [])
        if today() in days:
            return
        days.append(today()); del days[:-60]
        streak, d = 0, datetime.date.today()
        while d.isoformat() in days:
            streak, d = streak + 1, d - datetime.timedelta(days=1)
        save(self.data)
        if streak in (3, 7, 14, 30):
            self.achievement(f'¡{streak} días seguidos creando con Claude!')

    def pop_open(self):
        try:
            return bool(self.pop) and bool(self.pop.winfo_exists())
        except tk.TclError:
            return False

    def flush_queue(self):
        """Al cerrar su ventana: primero el permiso de Claude, después lo que te iba a decir."""
        if self.pop_open() or self.hidden:
            return
        if self.perm_queued:
            ev, where = self.perm_queued
            self.perm_queued = None
            self.permission(ev, where)
        elif self.queued and not self.perm_win:
            text, secs, title, when = self.queued
            self.queued = None
            if time.time() - when < 90:                         # si pasó mucho, ya no importa
                self.say(text, secs, title)

    def hush(self, b):
        if self.bubble is not b:
            return
        self.bubble = None

        def fade(a=1.0):                                        # se desvanece en vez de desaparecer de golpe
            if not b.winfo_exists():
                return
            if a <= 0:
                return b.destroy()
            try:
                b.attributes('-alpha', a)
            except tk.TclError:
                return b.destroy()
            b.after(25, fade, a - 0.2)
        fade()

    def hint(self, what, icon='…'):
        """Algo no urgente: no interrumpe. Te hace señas y te lo dice cuando pasas el mouse o le haces clic.
        what = texto, o una función (por ejemplo abrir la pregunta de relajarse)."""
        self.pending = (what, icon, time.time())

    def reveal(self, event=None):
        if not self.pending:
            if event is not None and self.state not in WORK | REACT | {'wave', 'climb', 'cling', 'meditate', 'think'} and not self.sleeping:
                self.start('wave', 40)                          # pasas el mouse: te saluda con su manita
            return False
        if self.pending[1] == '♥':
            self.heart_until = self.t + 50
        what = self.pending[0]
        self.pending = None
        self.start('happy', 25)
        what() if callable(what) else self.say(what)
        return True

    def reminder(self):
        self.last_remind = time.time()
        s, tasks, lines = latest_session(), self.data['tasks'], []
        if s:
            lines.append(f'Estamos creando: {short(s["first"], 60)}')
        if tasks:
            lines.append(f'Sigue: {short(tasks[0], 50)}')
        if self.pomo_end:
            lines.append(f'Quedan {int((self.pomo_end - time.time()) // 60) + 1} min de enfoque.')
        return '\n'.join(lines) or '¡Aquí estoy! Dame una tarea con clic derecho.'

    # ---------- vigila la PC cada segundo ----------
    def watch(self):
        now = time.time()
        full = fullscreen_now()
        if full != self.hidden:                                 # juego, video o presentación: se esconde
            self.hidden = full
            wins = [w for w in (self.root, self.perm_win, self.tag, self.bubble) if w]
            for w in wins:
                w.withdraw() if full else w.deiconify()
            if full:
                self.close_pop()
            else:
                self.flush_queue()
        try:
            idle, title_raw = idle_seconds(), active_title()
        except OSError:
            idle, title_raw = 0, ''
        title = title_raw.lower()
        if foreground_rect() == 'mine':                         # sus propias ventanas no cuentan
            title = self.last_title
        if title != self.last_title:
            self.switches = [x for x in self.switches if now - x < 600] + [now]
        self.last_title = title
        if idle > 5 * 60:
            self.active_since = now                             # hiciste una pausa
        relaxing = now < self.relax_until
        if self.pending and now - self.pending[2] > 15 * 60:   # si no lo miraste en 15 min, ya no importa
            self.pending = None
        if now - self.last_music_check > 15:                   # ¿qué estás escuchando?
            self.last_music_check = now
            try:
                track = now_playing()
            except OSError:
                track = None
            if track and track != self.playing:
                music = self.data.setdefault('music', [])
                if track not in music[-1:]:
                    self.data['music'] = (music + [track])[-60:]; save(self.data)
            self.playing = track
            seen = watching_from_title(title_raw)
            if seen and seen[2]:                                # recuerda en qué capítulo vas
                self.data.setdefault('episodes', {})[seen[1]] = seen[2]; save(self.data)
            if seen:
                lst = self.data.setdefault('seen', {}).setdefault(seen[0], [])
                if seen[1] not in lst[-1:]:
                    lst.append(seen[1]); del lst[:-60]; save(self.data)
        if (not self.sleeping and not self.pop and not self.pending and datetime.datetime.now().hour >= 19
                and self.data.get('evening') != today() and now - self.active_since > 2 * 60 * 60):
            self.data['evening'] = today(); save(self.data)
            self.hint(self.evening_plan, '♥')                    # terminaste un buen día: te propone un plan
        free = not self.sleeping and not relaxing and not self.pop and not self.pending
        if free and now - self.last_relax > RELAX_EVERY and self.stress_reason():
            self.last_relax = now
            self.hint(self.offer_relax, '☾')                    # te lo ofrece cuando lo mires
        elif free and now - self.last_coffee > COFFEE_EVERY and now - self.active_since > 60 * 60:
            self.last_coffee = now
            self.hint(self.offer_coffee, '☕')
        elif free and now - self.last_question > ASK_EVERY and self.next_question():
            self.last_question = now
            self.hint(self.ask_about_you, '?')
        if not self.sleeping and idle > IDLE_SLEEP:
            self.sleeping, self.state = True, 'idle'
        elif self.sleeping and idle < 3:
            self.wake()
            self.greet_or_remind('¡Volviste! Retomemos')

        is_song = bool(track_from_title(title, ''))             # música en YouTube no es distracción
        if any(w in title for w in DISTRACT) and not is_song and not relaxing:
            self.distract += 1
            if self.distract == DISTRACT_NUDGE:
                self.say('Oye… ¿volvemos a lo nuestro?', 5)
            self.prev_kind = 'distract'
        else:
            self.distract = 0
            kind = 'claude' if 'claude' in title else 'other'
            if kind == 'claude' and self.prev_kind != 'claude' and now - self.last_claude_cheer > 15 * 60:
                self.last_claude_cheer = now
                self.start('happy', 25); self.hop(9)            # se alegra, sin decir nada
            self.prev_kind = kind
        self.claude_events('claude' in title)
        self.live_tag()
        if int(now) % 5 == 0:
            self.refresh_theme()
        act = 'code' if self.claude_busy and not is_song else 'music' if is_song else next((name for name, keys in ACTIVITIES if any(k in title for k in keys)), None)
        if act != self.activity:                                # cambiaste de programa: él reacciona ya
            self.activity = act
            if act and self.state not in ('happy', 'think', 'climb', 'cling', 'meditate'):
                self.state_until = self.t

        if self.pomo_end and now >= self.pomo_end:
            self.pomo_end = None
            self.root.bell()
            self.say('¡Pomodoro listo! Descansa 5 minutos.', 8)
        if not self.sleeping and now - self.last_remind > REMIND_EVERY:
            self.hint(self.reminder())
        if not self.sleeping and not self.distract and not relaxing and now - self.last_motivation > MOTIVATE_EVERY:
            self.motivate(asked=False)
        if now - self.usage_checked > 10 * 60:                  # tu uso de Claude, cada 10 min
            self.usage_checked = now
            threading.Thread(target=lambda: (lambda u: self.inbox.put(lambda: self.on_usage(u)))(usage_status()), daemon=True).start()
        if now - self.auth_checked > 6 * 3600:                  # ¿sigue abierta su conexión con Claude?
            self.auth_checked = now
            threading.Thread(target=lambda: (lambda v: self.inbox.put(lambda: self.on_auth(*v)))(auth_verdict(auth_status())),
                             daemon=True).start()
        while not self.inbox.empty():                           # respuestas de la IA
            self.inbox.get()()
        self.root.after(1000, self.watch)

    def claude_events(self, looking):
        """Reacciona a lo que hace Claude Code. Si estás mirando a Claude, solo gestos; si no, te avisa corto."""
        try:
            with open(EVENTS, encoding='utf-8') as f:
                f.seek(self.events_pos if self.events_pos <= os.path.getsize(EVENTS) else 0)
                lines = f.readlines(); self.events_pos = f.tell()
        except OSError:
            return
        for line in lines:
            try:
                ev = json.loads(line)
            except ValueError:
                continue
            e, where = ev.get('e'), project_name(ev.get('cwd', ''))
            if self.sleeping and e not in ('need', 'perm'):
                self.claude_busy = e in ('busy', 'tool')
                continue
            if self.sleeping:
                self.wake()
            if e in ('busy', 'done', 'commit', 'tests_ok', 'tests_fail') or (e == 'tool' and ev['t'] - self.perm_t > 2):
                self.close_perm()                               # ya respondiste el permiso (async: el aviso puede llegar antes)
            if e == 'tool':
                self.claude_busy, self.doing, self.doing_t = True, ev.get('what', ''), time.time()
            elif e == 'perm':
                self.perm_t = ev['t']
                self.chime()
                self.permission(ev, where)
            elif e == 'busy':
                self.claude_busy, self.doing = True, ''         # trabaja a la par de Claude
                self.count_day()
            elif e == 'done':
                self.claude_busy, self.doing = False, ''
                self.start('jump', 30)
                if not looking:
                    self.chime()
                    self.say(f'¡Claude terminó! ✓\n{where}', 4)
            elif e == 'need':
                self.start('wave', 60)
                if not looking and not self.perm_win:           # si es un permiso, ya lo muestra la ventanita
                    self.say(f'Claude te necesita 👋\n{where}', 6)
            elif e == 'commit':
                self.start('clap', 40); self.heart_until = self.t + 50
                if not self.count_commit() and self.opt('talk') == 'Normal':
                    self.say('¡Commit! 🎉', 3)
            elif e == 'tests_ok':
                self.start('clap', 40)
                if self.opt('talk') == 'Normal':
                    self.say('Tests en verde ✓', 3)
            elif e == 'tests_fail':
                self.start('nod', 30)
                self.hint('Tests en rojo. Lo sacamos juntos 💪', '!')

    def permission(self, ev, where):
        """Claudecito te cuenta qué permiso pide Claude: un globo con piquito que sale de él y lo sigue.
        Solo informa; se aprueba o rechaza en Claude Code."""
        self.close_perm()
        if self.pop_open() or self.hidden:                      # no tapa tu ventana ni tu juego: lo muestra después
            self.perm_queued = (ev, where)
            self.start('wave', 80)
            return
        if self.bubble:
            self.hush(self.bubble)
        win = self.perm_win = tk.Toplevel(self.root)
        win.overrideredirect(True); win.attributes('-topmost', True)
        win.config(bg=KEY); win.attributes('-transparentcolor', KEY)
        c = tk.Canvas(win, bg=KEY, highlightthickness=0); c.pack()
        card = tk.Frame(c, bg=SURFACE)
        spark_header(card, 'Claude te pide permiso', where)
        f = os.path.basename(ev.get('detail', '')) if ev.get('tool') not in ('Bash', 'PowerShell') else ''
        ask = ASKS.get(ev.get('tool', ''), '').format(f=f or 'un archivo') or (ev.get('what') or 'trabajando').replace('usando', 'usar', 1).replace('trabajando', 'usar una herramienta')
        tk.Label(card, text=f'Quiere {ask}', bg=SURFACE, fg=INK, font=(SERIF, 13), wraplength=320, justify='left').pack(anchor='w', padx=18, pady=(6, 0))
        if ev.get('detail'):
            box = tk.Frame(card, bg=BEIGE); box.pack(fill='x', padx=16, pady=(10, 0))
            tk.Label(box, text=short(ev['detail'], 240), bg=BEIGE, fg=INK, font=('Consolas', 9), wraplength=300,
                     justify='left').pack(anchor='w', padx=10, pady=8)
        tk.Label(card, text='Apruébalo o recházalo en Claude Code.', bg=SURFACE, fg=SOFT, font=(SANS, 9)).pack(anchor='w', padx=18, pady=(10, 0))
        row = tk.Frame(card, bg=SURFACE); row.pack(fill='x', padx=16, pady=(14, 14))
        pill(row, 'Ir a Claude Code', lambda: (self.close_perm(), focus_claude()), 'primary').pack(side='right')
        pill(row, 'Cerrar', self.close_perm, 'ghost').pack(side='right', padx=(0, 6))
        tk.Frame(card, bg=SURFACE, width=340).pack()
        card.update_idletasks()
        cw, ch, r, tail = card.winfo_reqwidth() + 8, card.winfo_reqheight() + 8, 16, 11
        c.config(width=cw + 3, height=ch + tail + 3)
        round_rect(c, 2, 3, cw + 2, ch + 3, r, fill=SHADOW, outline=SHADOW)     # sombra suave
        round_rect(c, 0, 0, cw, ch, r, fill=SURFACE, outline=LINE)
        c.create_polygon(cw / 2 - 10, ch - 1, cw / 2 + 10, ch - 1, cw / 2, ch + tail, fill=SURFACE, outline=LINE)
        c.create_line(cw / 2 - 9, ch - 1, cw / 2 + 9, ch - 1, fill=SURFACE, width=2)  # une el piquito al globo
        c.create_window(4, 4, window=card, anchor='nw')
        win.bind('<Escape>', lambda _: self.close_perm())
        self.start('wave', 60)
        self.place()
        win.after(15 * 60 * 1000, lambda w=win: self.perm_win is w and self.close_perm())

    def close_perm(self):
        self.perm_queued = None
        if self.perm_win:
            self.perm_win.destroy(); self.perm_win = None

    def live_tag(self):
        """Etiquetita sobre su cabeza con lo que hace Claude ahora ('editando carrito.js')."""
        text = self.doing if self.claude_busy and self.doing and time.time() - self.doing_t < 120 and not self.sleeping else ''
        if not text or self.bubble or self.perm_win or self.pop_open():
            if self.tag:
                self.tag.destroy(); self.tag = None
            return
        if self.tag and self.tag.text == text:
            return
        if not self.tag:
            t = self.tag = tk.Toplevel(self.root)
            t.overrideredirect(True); t.attributes('-topmost', True)
            t.config(bg=KEY); t.attributes('-transparentcolor', KEY)
            t.c = tk.Canvas(t, bg=KEY, highlightthickness=0); t.c.pack()
        t, c = self.tag, self.tag.c
        t.text = text
        c.delete('all')
        label = c.create_text(26, 13, text=short(text, 34), anchor='w', font=(SANS, 9), fill=INK)
        w = c.bbox(label)[2] + 12
        c.config(width=w + 1, height=27)
        c.tag_lower(round_rect(c, 0, 0, w, 26, 13, fill=SURFACE, outline=LINE))
        draw_spark(c, 15, 13, 6)
        self.place()

    # ---------- su conexión con Claude ----------
    def on_auth(self, state, end):
        if state == 'ok' or not claude_exe():
            return
        if state == 'soon' and self.data.get('auth_warned') == today():
            return                                          # una vez al día basta
        if self.pending:
            self.auth_checked = time.time() - 6 * 3600 + 300   # ya hay algo esperando: vuelve a mirar en 5 min
            return
        self.data['auth_warned'] = today(); save(self.data)
        when = f'el {end:%d/%m}' if end else 'pronto'
        text = ('Se cerró mi conexión con Claude: sin ella no puedo saludarte ni darte ánimos con IA.' if state == 'off'
                else f'Mi conexión con Claude vence {when}. Si se cierra, me quedo sin IA.')
        self.hint(lambda: self.choice('Mi conexión con Claude', text, 'Toma un minuto: se abre una ventana para iniciar sesión.',
                                      [('Reconectar ahora', self.login)]), '!')

    def login(self):
        try:
            subprocess.Popen(['cmd', '/k', claude_exe(), 'auth', 'login'], creationflags=getattr(subprocess, 'CREATE_NEW_CONSOLE', 0))
            self.say('Sigue los pasos en la ventana que se abrió. Vuelvo a mirar en 2 minutos.', 5)
            self.auth_checked = time.time() - 6 * 3600 + 120
        except (OSError, TypeError):
            self.say('No encontré Claude Code para reconectar.', 4)

    # ---------- tu uso de Claude ----------
    def on_usage(self, full):
        if not full:
            return
        usage = self.usage = full['limits']
        self.usage_details = full['details']
        for u in usage:                                     # avisa al pasar 80% y 95%, una vez por periodo
            level = 95 if u['pct'] >= 95 else 80 if u['pct'] >= 80 else 0
            key = (u['name'], u['resets'])
            if level and self.usage_warned.get(key, 0) < level and not self.pending:
                self.usage_warned[key] = level
                tip = 'Guarda lo importante y deja lo pesado para después.' if level == 95 else 'Vamos bien, solo para que lo sepas.'
                self.hint(f'{u["name"]}: llevas {u["pct"]}% de tu uso de Claude.\n{tip}' +
                          (f'\nSe reinicia: {u["resets"]}' if u['resets'] else ''), '%')
                break

    def usage_window(self):
        self.close_pop()
        win = self.pop = popup(self.root)
        win.configure(highlightthickness=1, highlightbackground=LINE)
        head = spark_header(win, 'Tu uso de Claude')
        x = tk.Label(head, text='\uE711', bg=SURFACE, fg=SOFT, font=(ICONS, 9), cursor='hand2'); x.pack(side='right', anchor='n')
        x.bind('<Button-1>', lambda _: self.close_pop())
        body = tk.Frame(win, bg=SURFACE); body.pack(fill='x', padx=18, pady=(4, 0))
        foot = tk.Label(win, bg=SURFACE, fg=SOFT, font=(SANS, 9), justify='left')
        foot.pack(anchor='w', padx=18, pady=(12, 16))
        period = [0]

        def label(parent, text, fg=INK, size=10, **kw):
            w = tk.Label(parent, text=text, bg=SURFACE, fg=fg, font=(SANS, size), justify='left', **kw)
            return w

        def render():
            if self.pop is not win:
                return
            for w in body.winfo_children():
                w.destroy()
            if not self.usage:
                label(body, 'Ahora no pude ver tu uso. Revisa que Claude Code tenga tu sesión abierta.', wraplength=300).pack(anchor='w', pady=6)
            for u in self.usage or []:
                row = tk.Frame(body, bg=SURFACE); row.pack(fill='x', pady=(10, 0))
                label(row, u['name']).pack(side='left')
                label(row, f'{u["pct"]}%', SOFT).pack(side='right')
                bar = tk.Canvas(body, width=310, height=6, bg=SURFACE, highlightthickness=0); bar.pack(fill='x', pady=(6, 4))
                round_rect(bar, 0, 0, 310, 6, 3, fill=BEIGE, outline=BEIGE)
                if u['pct']:
                    fill = CLAY if u['pct'] >= 80 else INK
                    round_rect(bar, 0, 0, max(6, 3.1 * min(u['pct'], 100)), 6, 3, fill=fill, outline=fill)
                info = ' · '.join(x for x in (u.get('spent', ''), u['resets'] and f'se reinicia {u["resets"]}') if x)
                if info:
                    label(body, info[0].upper() + info[1:], SOFT, 9).pack(anchor='w')
            if self.usage_details:
                tk.Frame(body, bg=LINE, height=1).pack(fill='x', pady=(16, 10))
                top = tk.Frame(body, bg=SURFACE); top.pack(fill='x')
                label(top, 'Qué está gastando tu uso').pack(side='left')
                tabs = tk.Frame(top, bg=FILL2); tabs.pack(side='right')
                for k, d in enumerate(self.usage_details):           # 24 h / 7 días
                    on = k == period[0]
                    t = tk.Label(tabs, text=d['name'].replace('Últimas ', '').replace('Últimos ', ''), padx=8, pady=1, cursor='hand2',
                                 bg=SURFACE if on else FILL2, fg=INK if on else SOFT, font=(SANS_B if on else SANS, 9))
                    t.pack(side='left', padx=2, pady=2)
                    t.bind('<Button-1>', lambda _, k=k: (period.__setitem__(0, k), render()))
                d = self.usage_details[min(period[0], len(self.usage_details) - 1)]
                label(body, f'{d["requests"]} pedidos · {d["sessions"]} sesiones · aproximado, solo en esta PC', SOFT, 9).pack(anchor='w', pady=(6, 4))
                for pct, text in d['tips']:
                    row = tk.Frame(body, bg=SURFACE); row.pack(fill='x', pady=3)
                    label(row, f'{pct}%', SOFT, 9, width=4, anchor='w').pack(side='left', anchor='n')
                    label(row, text, wraplength=270).pack(side='left', fill='x')
                for text in d['top']:
                    label(body, text, SOFT, 9, wraplength=310).pack(anchor='w', pady=(4, 0))
            foot.config(text='Te aviso si pasas el 80%.')
            self.place_popup(win)

        render()
        foot.config(text='Actualizando…')
        def refresh():
            u = usage_status()
            self.inbox.put(lambda: (self.on_usage(u), render()))
        threading.Thread(target=refresh, daemon=True).start()
        win.bind('<Escape>', lambda _: self.close_pop())
        self.place_popup(win)
        win.focus_force()

    # ---------- hablar con él ----------
    def chat(self):
        self.close_pop()
        self.chat_at = time.time()
        win = self.pop = popup(self.root)
        win.configure(highlightthickness=1, highlightbackground=LINE)
        spark_header(win, 'Claudecito', 'Sabe en qué estás trabajando')
        log = tk.Frame(win, bg=SURFACE); log.pack(fill='x', padx=18)

        def render():
            for w in log.winfo_children():
                w.destroy()
            turns = self.chat_log[-6:] or [('yo', '¿Qué necesitas? Te recuerdo en qué íbamos, te ayudo con un error o te doy ánimos.')]
            for who, text in turns:
                if who == 'tú':
                    soft_bubble(log, text).pack(anchor='e', pady=(10, 0))
                elif text == '…':
                    tk.Label(log, text='Pensando…', bg=SURFACE, fg=SOFT, font=(SERIF, 11, 'italic')).pack(anchor='w', pady=(10, 0))
                else:
                    tk.Label(log, text=text, bg=SURFACE, fg=INK, font=(SERIF, 12), wraplength=330,
                             justify='left').pack(anchor='w', pady=(10, 0))
            if win.winfo_exists():
                self.place_popup(win)

        def done(ans):
            self.chat_log[-1] = ('yo', ans.strip() if ans else 'Ahora no pude hablar con Claude. Revisemos mi conexión.')
            if not ans:
                self.auth_checked = 0                       # quizá se cerró la sesión: lo revisa ya
            if self.pop is win:
                render()
            elif ans:
                self.say(short(ans.strip(), 160))

        def ask(q):
            if self.ai_busy:
                return
            talk = ''.join(f'{"Usuario" if w == "tú" else "Tú"}: {t}\n' for w, t in self.chat_log[-6:])
            self.chat_log = (self.chat_log + [('tú', q), ('yo', '…')])[-12:]
            render()
            self.ai(self.context() + (f'Conversación hasta ahora:\n{talk}\n' if talk else '') +
                    f'El usuario te escribe: {q}\nResponde en 1 a 3 frases cortas (máximo 280 caracteres). '
                    'Si pide ayuda técnica, da el paso concreto. Si no sabes algo de su proyecto, dilo sin inventar.', done)
        box, entry = composer(win, 'Escríbele a Claudecito', ask)
        box.pack(padx=14, pady=(14, 14))
        win.bind('<Escape>', lambda _: self.close_pop())
        render()
        win.focus_force(); entry.focus_set()

    def wake(self):
        self.sleeping = False

    # ---------- IA: saludo del día y ánimos ----------
    def context(self):
        now, s, day = datetime.datetime.now(), latest_session(), self.data.get('day', {})
        bits = [f'Son las {now:%H:%M}.']
        if day.get('date') == today() and day.get('plan'):
            bits.append(f'Su plan de hoy: {day["plan"]}.')
        if s:
            bits.append(f'En Claude Code está creando: {short(s["first"], 200)}. Lo último que pidió: {short(s["last"], 200)}.')
        if self.data['tasks']:
            bits.append('Tareas pendientes: ' + '; '.join(self.data['tasks'][:5]) + '.')
        if self.activity:
            bits.append(f'Ahora mismo está {DOING[self.activity]}.')
        worked = int((time.time() - self.active_since) // 60)
        if worked >= 60:
            bits.append(f'Lleva {worked} minutos trabajando sin pausa: si lo ves bien, sugiérele un respiro.')
        facts = '; '.join(f'{ABOUT[k].lower()}: {v}' for k, v in self.profile().items() if k in ABOUT)
        if facts:
            bits.append(f'Lo que sabes de esta persona: {facts}.')
        if self.playing:
            bits.append(f'Está escuchando: {self.playing}.')
        return ' '.join(bits) + '\n\n'

    def ai(self, prompt, done):
        """Pregunta a Claude en otro hilo (para no congelarlo) y llama done(respuesta o None)."""
        if self.ai_busy:
            return
        self.ai_busy = True
        self.start('think', 400)
        def work():
            ans = ask_claude(prompt)
            self.inbox.put(lambda: (setattr(self, 'ai_busy', False), self.start('idle', 20), done(ans)))
        threading.Thread(target=work, daemon=True).start()

    def greet_or_remind(self, title='¡Hola! Soy Claudecito'):
        if self.data.get('day', {}).get('date') != today():
            self.greet()
        else:
            self.start('happy', 30); self.hop(9)
            self.hint(self.reminder())

    def greet(self):
        hour = datetime.datetime.now().hour
        hello = '¡Buenos días' if hour < 12 else '¡Buenas tardes' if hour < 19 else '¡Buenas noches'
        name = self.profile().get('name')
        hello += f', {name}!' if name else '!'
        s = latest_session()
        hint = f'La última vez estábamos en: {short(s["first"], 90)}' if s else ''
        self.start('wave', 60)
        self.ask(hello, random.choice(['¿En qué trabajaremos hoy?', '¿Qué tienes preparado para hoy?']), hint, self.got_plan)

    def got_plan(self, plan):
        self.data['day'] = {'date': today(), 'plan': plan}
        save(self.data)
        if not plan:
            self.say('¡Va! Aquí estoy si me necesitas.', 4)
            return
        prompt = (self.context() + f'El usuario te acaba de decir qué hará hoy: "{plan}". Responde SOLO con un JSON así: '
                  '{"message": "frase motivadora muy corta (máximo 12 palabras) que mencione su plan", '
                  '"tasks": ["2 a 4 tareas concretas, máximo 6 palabras cada una"]}')
        def done(ans):
            data = parse_json(ans) or {}
            tasks = [str(t).strip() for t in data.get('tasks', []) if str(t).strip()][:4] or [plan]
            for t in tasks:
                if t not in self.data['tasks']:
                    self.data['tasks'].append(t)
            save(self.data)
            msg = data.get('message') or '¡Me encanta ese plan! Vamos con todo.'
            self.say(f'{msg}\n✓ {len(tasks)} tarea{"s" if len(tasks) > 1 else ""} en tu lista', 9)
        self.ai(prompt, done)

    def motivate(self, asked=True):
        self.last_motivation = time.time()
        prompt = (self.context() + 'Escribe UN solo mensaje muy corto (máximo 12 palabras), cálido, para animarlo '
                  'ahora mismo, conectado con lo que está haciendo o su plan de hoy. Solo el mensaje.')
        show = self.say if asked else (lambda text: self.hint(text, '♥'))   # si no lo pediste, te lo guarda
        self.ai(prompt, lambda ans: show(ans or random.choice(MOTIVATION)))

    def stress_reason(self):
        """Frase de por qué cree que estás estresado, o '' si estás bien."""
        worked = (time.time() - self.active_since) / 60
        if worked * 60 > STRESS_WORK:
            return f'Llevas {int(worked)} minutos sin parar.'
        if len(self.switches) > 30:
            return 'Te veo saltando de ventana en ventana.'
        if datetime.datetime.now().hour >= 23:
            return 'Ya es tarde y seguimos trabajando.'
        return ''

    # ---------- conocerte ----------
    def profile(self):
        return self.data.setdefault('profile', {})

    def next_question(self):
        asked = self.data.setdefault('asked', {})
        if asked.get('date') != today():
            asked.clear(); asked.update(date=today(), n=0, skip=[])
        if asked['n'] >= ASKS_PER_DAY:
            return None
        return next((q for q in QUESTIONS if q[0] not in self.profile() and q[0] not in asked['skip']), None)

    def ask_about_you(self, q=None):
        first = self.next_question()                            # también prepara el contador de hoy
        q = q or first
        if not q:
            return self.say('¡Ya te conozco un montón!', 3)
        key, question, hint = q
        self.data['asked']['n'] += 1
        self.start('wave', 40)

        def got(answer):
            if not answer:
                self.data['asked']['skip'].append(key); save(self.data)
                return self.say('¡Va! Otro día me cuentas.', 3)
            self.profile()[key] = answer
            save(self.data)
            self.start('jump', 30); self.heart_until = self.t + 50
            self.say(REACTIONS.get(key, '¡Anotado! Ya te conozco un poquito más.').format(a=answer), 4)
        self.ask('Conociéndote', question, hint, got)

    def offer_coffee(self):
        self.last_coffee = time.time()
        coffee = self.profile().get('coffee')
        if not coffee:
            return self.ask_about_you(QUESTIONS[1])
        self.start('coffee', 60)
        self.choice('Cafecito', f'¿Quieres un cafecito {coffee}? Te lo preparo.', '', [('¡Sí, porfa!', self.serve_coffee)])

    def serve_coffee(self):
        coffee = self.profile().get('coffee', '')
        self.relax_until = time.time() + 5 * 60
        self.active_since = time.time()                         # una pausa cuenta como descanso
        self.start('coffee', 5 * 60 * 1000 // TICK)
        self.heart_until = self.t + 50
        self.say(f'Aquí tienes tu café {coffee}. ¡Disfrútalo!', 5)

    def music_taste(self):
        """Qué música poner para relajarse: lo que te gusta o lo que más escuchas."""
        p = self.profile()
        top = top_artists(self.data.get('music', []), 1)
        return p.get('relax_music') or p.get('music') or (top[0] if top else '')

    def about_you_window(self):
        self.close_pop()
        win = self.pop = popup(self.root)
        win.configure(highlightthickness=1, highlightbackground=LINE)
        spark_header(win, 'Lo que sé de ti')
        facts = [(ABOUT[k], v) for k, v in self.profile().items() if k in ABOUT]
        artists = top_artists(self.data.get('music', []))
        if artists:
            facts.append(('Lo que más escuchas', ', '.join(artists)))
        seen = self.data.get('seen', {})
        for k, label in SEEN.items():
            top = sorted(set(seen.get(k, [])), key=lambda x: -seen[k].count(x))[:3]
            if top:
                facts.append((label, ', '.join(top)))
        tk.Frame(win, bg=SURFACE, height=6).pack()
        if not facts:
            tk.Label(win, text='Todavía nada. ¡Cuéntame de ti!', bg=CREAM, fg=SOFT, font=(SANS, 10)).pack(anchor='w', padx=18)
        for label, value in facts:
            row = tk.Frame(win, bg=CREAM); row.pack(fill='x', padx=18, pady=2)
            tk.Label(row, text=label, bg=CREAM, fg=SOFT, font=(SANS, 9), width=20, anchor='w').pack(side='left')
            tk.Label(row, text=value, bg=CREAM, fg=INK, font=(SANS, 10), anchor='w', wraplength=220, justify='left').pack(side='left')
        row = tk.Frame(win, bg=SURFACE); row.pack(fill='x', padx=16, pady=(16, 16))

        def ask_now():
            self.close_pop()
            q = next((q for q in QUESTIONS if q[0] not in self.profile()), None)
            self.data.setdefault('asked', {'date': today(), 'n': 0, 'skip': []})
            self.ask_about_you(q) if q else self.say('¡Ya me contaste todo!', 3)

        def forget_all():
            self.data['profile'], self.data['music'], self.data['seen'] = {}, [], {}
            save(self.data); self.close_pop()
            self.say('Listo, lo olvidé todo. Empezamos de cero.', 4)
        pill(row, 'Pregúntame algo', ask_now, 'primary').pack(side='right')
        pill(row, 'Cerrar', self.close_pop, 'ghost').pack(side='right', padx=(0, 6))
        pill(row, 'Olvidar todo', forget_all, 'ghost').pack(side='left')
        win.bind('<Escape>', lambda _: self.close_pop())
        self.place_popup(win)
        win.focus_force()

    def tastes(self):
        """Todo lo que sabe de tus gustos, en una línea para Claude."""
        p, seen = self.profile(), self.data.get('seen', {})
        bits = [f'{ABOUT[k].lower()}: {p[k]}' for k in ('music', 'relax_music', 'series', 'movies', 'creators', 'snack', 'break')
                if p.get(k)]
        artists = top_artists(self.data.get('music', []))
        if artists:
            bits.append('lo que más escucha: ' + ', '.join(artists))
        for k, label in SEEN.items():
            top = sorted(set(seen.get(k, [])), key=lambda x: -seen[k].count(x))[:3]
            if top:
                bits.append(f'{label.lower()}: ' + ', '.join(top))
        for show, ep in list(self.data.get('episodes', {}).items())[-3:]:
            bits.append(f'va por el {ep} de {show}')
        return '; '.join(bits)

    def suggest_fun(self, evening=False):
        """Claude te propone algo bueno para tu pausa (o tu noche) según tus gustos."""
        likes = self.tastes()
        if not likes:
            return self.ask_about_you(next((q for q in QUESTIONS if q[0] in ('series', 'creators', 'movies')
                                            and q[0] not in self.profile()), None))
        when = 'para su noche, después de trabajar' if evening else 'para una pausa de 15 minutos en su trabajo'
        prompt = (self.context() + f'Sus gustos: {likes}.\nPropón UNA actividad concreta y buena {when}, basada en sus gustos: '
                  'un capítulo, un directo, una película parecida a las que le gustan, música, un snack o salir a caminar. '
                  'Si sabes en qué capítulo va de una serie, propón seguir con el siguiente. '
                  'Si recomiendas algo nuevo, que sea real y conocido, y di en pocas palabras por qué le gustaría. '
                  'Máximo 160 caracteres, cálido, en español, sin comillas.')

        def done(ans):
            eps = list(self.data.get('episodes', {}).items())
            fallback = random.choice([x for x in (
                f'¿Seguimos con {eps[-1][0]}? Vas por el {eps[-1][1]}.' if eps else '',
                f'¿Un capítulo de {self.profile().get("series")}?' if self.profile().get('series') else '',
                f'¿Vemos qué hace {self.profile().get("creators")}?' if self.profile().get('creators') else '',
                f'¿Y si pones {self.music_taste()} y caminas un ratito?' if self.music_taste() else '') if x] or ['¿Una caminata corta?'])
            self.relax_until = time.time() + 15 * 60
            self.active_since = time.time()                     # una pausa cuenta como descanso
            self.start('happy', 40); self.heart_until = self.t + 50
            self.say(short(ans.strip(), 200) if ans else fallback, 9, title='Una idea para ti')
        self.ai(prompt, done)

    def evening_plan(self):
        self.choice('Buen trabajo hoy', '¿Te propongo un plan para la noche con lo que te gusta?',
                    'Una peli, un capítulo, un directo o algo distinto.', [('Sí, propónme algo', lambda: self.suggest_fun(True))])

    def offer_relax(self):
        self.last_relax = time.time()
        self.start('happy', 30)
        self.choice('Un respiro',
                    'Hagamos una pausa. ¿Te propongo algo de lo que te gusta, ponemos música o meditamos 5 minutos?'
                    if self.tastes() else random.choice([f'¿Qué tal si ponemos un poquito de {self.music_taste() or "música"} y nos relajamos juntos?',
                                   '¿Y si meditamos 5 minutos? Nos ayudará a pensar mucho mejor a los dos.',
                                   'Hagamos una pausa juntos. ¿Música o meditamos 5 minutos?']),
                    self.stress_reason(),
                    [('Algo que me guste', self.suggest_fun), ('Poner ' + (short(self.music_taste(), 16) or 'música'), self.relax_music),
                     ('Meditar', self.meditate)])

    def relax_music(self):
        self.relax_until = time.time() + 15 * 60                # 15 min sin regaños ni recordatorios
        taste = self.music_taste()
        try:                                                    # tu música en Spotify, si lo tienes
            os.startfile('spotify:search:' + urllib.parse.quote(taste or 'lofi relax'))
        except OSError:
            os.startfile(RELAX_URL if not taste else
                         'https://www.youtube.com/results?search_query=' + urllib.parse.quote(taste + ' relajante'))
        self.start('music', 15 * 60 * 1000 // TICK)
        self.say('¡A relajarnos juntos!', 4)

    def refresh_theme(self):
        """Claro, oscuro o como Windows. Si cambia, las ventanas se vuelven a dibujar con los colores nuevos."""
        mode = self.data.get('theme', 'auto')
        want = ('dark' if system_dark() else 'light') if mode == 'auto' else mode
        if want == self.theme_now:
            return
        first, self.theme_now = self.theme_now is None, want
        apply_theme(want)
        if not first:
            self.close_pop()
            if self.tag:
                self.tag.destroy(); self.tag = None

    def cycle_theme(self):
        order = list(THEME_NAMES)
        mode = order[(order.index(self.data.get('theme', 'auto')) + 1) % len(order)]
        self.data['theme'] = mode; save(self.data)
        self.refresh_theme()
        self.say(f'Tema: {THEME_NAMES[mode].lower()}' + (' (como Windows)' if mode == 'auto' else ''), 3)

    def place_popup(self, win):
        """Pega la ventana a Claudecito: encima de su cabeza (o debajo si no cabe) con un piquito que lo señala."""
        win.update_idletasks()
        pw, ph, mo = win.winfo_reqwidth(), win.winfo_reqheight(), self.mon()
        cx, head = self.x + self.w / 2, int(self.y + (ROWS - 12) * S)
        wx = min(max(mo.left + 4, int(cx - pw / 2)), mo.right - pw - 4)
        up = head - ph - 12 >= 0                                # cabe arriba
        wy = head - ph - 12 if up else int(self.y + self.h + 10)
        win.geometry(f'+{wx}+{wy}')
        win.at = (self.x, self.y)
        if not getattr(win, 'tail', None):
            if self.bubble:                                     # su ventana manda: nada flota encima
                self.bubble.destroy(); self.bubble = None
            if self.tag:
                self.tag.destroy(); self.tag = None
            round_corners(win)
            t = win.tail = tk.Toplevel(self.root)
            t.overrideredirect(True); t.attributes('-topmost', True)
            t.config(bg=KEY); t.attributes('-transparentcolor', KEY)
            t.c = tk.Canvas(t, width=24, height=12, bg=KEY, highlightthickness=0); t.c.pack()
            t.up = None
            win.bind('<Destroy>', lambda e, w=win: e.widget is w and w.tail.destroy(), add='+')
        t = win.tail
        if t.up != up:                                          # dibuja el piquito hacia abajo o hacia arriba
            t.up = up
            t.c.delete('all')
            a, b = (0, 11) if up else (11, 0)
            t.c.create_polygon(1, a, 23, a, 12, b, fill=SURFACE, outline=LINE)
            t.c.create_line(2, a, 22, a, fill=SURFACE, width=2)  # tapa el borde: el piquito sale de la ventana
        tx = min(max(cx, wx + 22), wx + pw - 22)
        t.geometry(f'+{int(tx - 12)}+{wy + ph - 1 if up else wy - 11}')
        t.lift()

    def meditate(self):
        self.relax_until = time.time() + MEDITATION + 60
        self.start('meditate', MEDITATION * 1000 // TICK)
        self.close_pop()
        win = self.pop = popup(self.root)
        win.configure(highlightthickness=1, highlightbackground=LINE)
        spark_header(win, 'Meditemos juntos')
        cv = tk.Canvas(win, width=260, height=200, bg=CREAM, highlightthickness=0); cv.pack(padx=18)
        phase = tk.Label(win, bg=CREAM, fg=INK, font=(SERIF, 16)); phase.pack()
        left = tk.Label(win, bg=CREAM, fg=SOFT, font=(SANS, 9)); left.pack(pady=(2, 0))
        stop = pill(win, 'Terminar', lambda: finish(False), 'ghost'); stop.pack(pady=(6, 14))
        t0 = time.time()

        def finish(completed):
            self.close_pop()
            self.relax_until = time.time()
            self.start('happy', 30)
            if completed:
                self.say('¿Mejor? Ahora sí, con la mente clara.', 6)

        def frame():
            if not win.winfo_exists():
                return
            el = time.time() - t0
            if el >= MEDITATION:
                return finish(True)
            cyc = el % 10                                       # 4 s inhala, 2 s sostén, 4 s exhala
            if cyc < 4:
                txt, r = 'Inhala…', 30 + 55 * cyc / 4
            elif cyc < 6:
                txt, r = 'Sostén', 85
            else:
                txt, r = 'Exhala…', 85 - 55 * (cyc - 6) / 4
            cv.delete('all')
            cv.create_oval(40, 10, 220, 190, outline=LINE, width=1)
            cv.create_oval(130 - r, 100 - r, 130 + r, 100 + r, fill=MED, outline=ORANGE, width=2)
            phase.config(text=txt)
            rest = int(MEDITATION - el)
            left.config(text=f'{rest // 60}:{rest % 60:02d}')
            win.after(50, frame)

        self.place_popup(win)
        self.say('Respira conmigo, sigue el círculo.', 4)
        frame()

    def choice(self, title, question, hint, options):
        """Pregunta con botones; options = [(texto, acción), ...] (el primero resaltado) + 'Ahora no'."""
        self.close_pop()
        win = self.pop = popup(self.root)
        win.configure(highlightthickness=1, highlightbackground=LINE)
        spark_header(win, title)
        tk.Label(win, text=question, bg=SURFACE, fg=INK, font=(SERIF, 13), wraplength=320, justify='left').pack(anchor='w', padx=18, pady=(6, 0))
        if hint:
            tk.Label(win, text=hint, bg=SURFACE, fg=SOFT, font=(SANS, 9), wraplength=320, justify='left').pack(anchor='w', padx=18, pady=(6, 0))
        row = tk.Frame(win, bg=SURFACE); row.pack(fill='x', padx=16, pady=(16, 16))
        for i, (label, action) in enumerate(reversed(options)):
            first = i == len(options) - 1
            pill(row, label, lambda a=action: (self.close_pop(), a()), 'primary' if first else 'secondary').pack(side='right', padx=(6, 0))
        pill(row, 'Ahora no', self.close_pop, 'ghost').pack(side='right')
        win.bind('<Escape>', lambda _: self.close_pop())
        self.place_popup(win)
        win.focus_force()

    def ask(self, title, question, hint, on_answer):
        """Pregunta con una cajita para responder."""
        self.close_pop()
        win = self.pop = popup(self.root)
        win.configure(highlightthickness=1, highlightbackground=LINE)
        spark_header(win, title)
        tk.Label(win, text=question, bg=SURFACE, fg=INK, font=(SERIF, 14), wraplength=320, justify='left').pack(anchor='w', padx=18, pady=(6, 0))
        if hint:
            tk.Label(win, text=hint, bg=SURFACE, fg=SOFT, font=(SANS, 9), wraplength=320, justify='left').pack(anchor='w', padx=18, pady=(6, 0))

        def answer(text):
            self.close_pop()
            on_answer(text)
        box, entry = composer(win, 'Escribe tu respuesta', answer)
        box.pack(padx=14, pady=(14, 0))
        row = tk.Frame(win, bg=SURFACE); row.pack(fill='x', padx=16, pady=(6, 12))
        pill(row, 'Ahora no', lambda: answer(''), 'ghost').pack(side='right')
        win.bind('<Escape>', lambda _: answer(''))
        self.place_popup(win)
        win.focus_force(); entry.focus_set()

    def toggle_pomodoro(self):
        if self.pomo_end:
            self.pomo_end = None; self.say('Pomodoro detenido.', 3)
        else:
            self.pomo_end = time.time() + POMODORO
            self.start('code', 1200)
            self.say('25 minutos de enfoque. ¡A darle!', 4)

    def open_project(self):
        s = latest_session()
        if s and s['cwd'] and os.path.isdir(s['cwd']):
            os.startfile(s['cwd'])
        else:
            self.say('No encuentro la carpeta del proyecto.', 4)

    def toggle_startup(self):
        if os.path.exists(STARTUP):
            os.remove(STARTUP)
            self.say('Ya no apareceré al encender la PC.', 3)
        else:
            with open(STARTUP, 'w', encoding='utf-8') as fh:
                fh.write('@start "" ' + ' '.join(f'"{a}"' for a in pet_args()) + '\n')
            self.say('Listo, apareceré al encender la PC.', 4)

    def tasks_window(self):
        self.close_pop()
        win = self.pop = popup(self.root)
        win.configure(highlightthickness=1, highlightbackground=LINE)

        head = tk.Frame(win, bg=CREAM); head.pack(fill='x')
        spark_icon(head).pack(side='left', padx=(16, 0), pady=(14, 8))
        title = tk.Label(head, bg=SURFACE, fg=INK, font=(SANS_B, 11))
        title.pack(side='left', padx=8, pady=(14, 8))
        close = tk.Label(head, text='\uE711', bg=SURFACE, fg=SOFT, font=(ICONS, 10), cursor='hand2')
        close.pack(side='right', padx=12)
        close.bind('<Button-1>', lambda _: self.close_pop())


        tk.Frame(win, bg=LINE, height=1).pack(fill='x', padx=12)
        box = tk.Frame(win, bg=CREAM); box.pack(fill='both', padx=10, pady=(8, 4))

        def refresh():
            for c in box.winfo_children():
                c.destroy()
            n = len(self.data['tasks'])
            title.config(text=f'Tus tareas  ·  {n}' if n else 'Tus tareas')
            if not n:
                tk.Label(box, text='Todo listo. Agrega una tarea abajo.', bg=CREAM, fg=SOFT,
                         font=(SANS, 10)).pack(anchor='w', padx=6, pady=10)
            for t in self.data['tasks']:
                row = tk.Frame(box, bg=CREAM, cursor='hand2'); row.pack(fill='x')
                dot = tk.Label(row, text='\uE739', bg=SURFACE, fg=SOFT, font=(ICONS, 12))
                txt = tk.Label(row, text=t, bg=CREAM, fg=INK, font=(SANS, 10), anchor='w', justify='left', wraplength=250)
                dot.pack(side='left', padx=(6, 6)); txt.pack(side='left', fill='x', expand=True, pady=4)
                for wdg in (row, dot, txt):
                    wdg.bind('<Enter>', lambda _, ws=(row, dot, txt): [x.config(bg=HOVER) for x in ws])
                    wdg.bind('<Leave>', lambda _, ws=(row, dot, txt): [x.config(bg=CREAM) for x in ws])
                    wdg.bind('<Button-1>', lambda _, t=t, dot=dot, txt=txt: done(t, dot, txt))

        def done(t, dot, txt):
            dot.config(text='\uE73A', fg=ORANGE); txt.config(fg=SOFT, font=(SANS, 10, 'overstrike'))
            def remove():
                if t in self.data['tasks']:
                    self.data['tasks'].remove(t); save(self.data)
                if win.winfo_exists():
                    refresh()
            win.after(450, remove)
            self.start('jump', 40)
            self.heart_until = self.t + 50
            self.say(random.choice(['¡Bien hecho!', '¡Una menos!', '¡Eres una máquina!']), 3)

        def add(t):
            self.data['tasks'].append(t); save(self.data); refresh()
        box_in, entry = composer(win, 'Agrega una tarea', add, icon='\uE710', width=320)
        box_in.pack(padx=12, pady=(6, 12))
        win.bind('<Escape>', lambda _: self.close_pop())
        refresh()
        self.place_popup(win)
        win.focus_force(); entry.focus_set()


def _selftest():
    import tempfile
    lines = [
        {'type': 'user', 'cwd': r'C:\x\tienda', 'message': {'content': [{'type': 'text', 'text': '<system-reminder>ruido</system-reminder>'}, {'type': 'text', 'text': 'Crea una tienda'}]}},
        {'type': 'user', 'message': {'content': [{'type': 'tool_result', 'content': 'x'}]}},
        {'type': 'user', 'isSidechain': True, 'message': {'content': 'subagente'}},
        {'type': 'user', 'cwd': r'C:\x\tienda', 'message': {'content': '[Request interrupted by user]'}},
        {'type': 'user', 'cwd': r'C:\x\tienda', 'message': {'content': 'agrega el carrito'}},
    ]
    with tempfile.NamedTemporaryFile('w', suffix='.jsonl', delete=False, encoding='utf-8') as fh:
        fh.write('\n'.join(json.dumps(l, separators=(',', ':')) for l in lines) + '\nbasura\n')
    info = session_info(fh.name); os.remove(fh.name)
    assert info == {'first': 'Crea una tienda', 'last': 'agrega el carrito', 'cwd': r'C:\x\tienda'}, info
    assert project_name(r'C:\a\scratch-workspaces\b') == 'una sesión sin carpeta'
    art = BODY + [l for legs in LEGS.values() for l in legs]
    assert all(len(r) == 18 for r in art) and all(len(r) == 14 for r in LAPTOP)
    assert set(''.join(art + LAPTOP)) <= set(PAL) | {'.'}
    assert all(BODY[y][e] == 'K' for e in EYES for y in (2, 3))
    assert parse_json('Claro: {"message": "hola", "tasks": ["a"]} listo') == {'message': 'hola', 'tasks': ['a']}
    assert parse_json('sin json') is None and parse_json(None) is None
    assert track_from_title('Bad Bunny - Monaco', 'spotify.exe') == 'Bad Bunny - Monaco'
    assert track_from_title('Spotify Premium', 'spotify.exe') is None
    assert track_from_title('Notas - Bloc de notas', 'notepad.exe') is None
    assert track_from_title('Flowers - YouTube Music - Google Chrome', 'chrome.exe') == 'Flowers'
    assert track_from_title('(17) Fazzini & Franky - Puff Puff Pass [EP] - YouTube - Brave', 'brave.exe') == 'Fazzini & Franky - Puff Puff Pass [EP]'
    assert track_from_title('Cómo hacer pan - YouTube - Brave', 'brave.exe') is None
    assert top_artists(['A - x', 'B - y', 'A - z']) == ['A', 'B']
    assert hook_event({'hook_event_name': 'Stop', 'cwd': 'C:\\x'})['e'] == 'done'
    assert hook_event({'hook_event_name': 'PostToolUse', 'tool_name': 'Bash', 'tool_input': {'command': 'git commit -m x'}})['e'] == 'commit'
    assert hook_event({'hook_event_name': 'PostToolUseFailure', 'tool_name': 'Bash', 'tool_input': {'command': 'npm test'}})['e'] == 'tests_fail'
    assert hook_event({'hook_event_name': 'PostToolUse', 'tool_name': 'Bash', 'tool_input': {'command': 'python -m pytest -q'}})['e'] == 'tests_ok'
    assert hook_event({'hook_event_name': 'PostToolUse', 'tool_name': 'Bash', 'tool_input': {'command': 'ls'}}) is None
    ev = hook_event({'hook_event_name': 'PreToolUse', 'tool_name': 'Edit', 'tool_input': {'file_path': 'C:\\x\\carrito.js'}})
    assert ev['e'] == 'tool' and ev['what'] == 'editando carrito.js', ev
    ev = hook_event({'hook_event_name': 'PermissionRequest', 'tool_name': 'Bash', 'tool_input': {'command': 'npm install'}})
    assert ev['e'] == 'perm' and ev['detail'] == 'npm install' and ev['what'] == 'usando la terminal', ev
    assert tool_words('Bash', {'command': 'npx vitest'})[0] == 'corriendo los tests'
    assert watching_from_title('(3) Ibai - Twitch') == ('creators', 'Ibai', '')
    assert watching_from_title('Twitch - Twitch') is None and watching_from_title('Netflix') is None
    assert watching_from_title('Watch One Piece - Crunchyroll') == ('series', 'One Piece', '')
    assert watching_from_title('Watch One Piece Episode 1071 - Crunchyroll') == ('series', 'One Piece', 'capítulo 1071')
    assert watching_from_title('Ver Andor T1:E5 | Disney+') == ('series', 'Andor', 'T1 E5')
    assert episode_of('Stranger Things - Season 2 Episode 3') == 'T2 E3' and episode_of('Notas del capítulo') == ''
    assert watching_from_title('Ver Andor | Disney+') == ('series', 'Andor', '')
    assert tool_words('mcp__1a59c906-04da-521d-bda7__read', {})[0] == 'usando una conexión'
    assert tool_words('mcp__github__create_pr', {})[0] == 'usando github'
    assert isinstance(SETTINGS, str) and SETTINGS.endswith('settings.json')   # que nada pise la ruta de Claude Code
    assert tool_words('AskUserQuestion', {'questions': [{'question': '¿Cuál?'}]}) == ('haciéndote una pregunta', '¿Cuál?')
    utc = datetime.timezone.utc
    t0 = datetime.datetime(2026, 12, 15, tzinfo=utc)
    assert auth_verdict(None)[0] == 'off' and auth_verdict({'loggedIn': False})[0] == 'off'
    assert auth_verdict({'loggedIn': True, 'loginExpiresAt': '2026-12-18T05:47:31.972Z'}, t0)[0] == 'ok'
    assert auth_verdict({'loggedIn': True, 'loginExpiresAt': '2026-12-17T05:00:00Z'}, t0)[0] == 'soon'
    assert auth_verdict({'loggedIn': True, 'loginExpiresAt': '2026-12-14T05:00:00Z'}, t0)[0] == 'off'
    assert auth_verdict({'loggedIn': True}, t0)[0] == 'ok'
    sample = ('Current session: 61% used · 3h 41m of 5h · resets Dec 15, 2:30am (America/Bogota)\n'
              'Current week (all models): 9% used · day 1 of 7 · resets Dec 21, 4pm (America/Bogota)\n'
              'Current week (Sonnet only): 88% used · resets Dec 21, 4pm\nLast 24h · 150 requests')
    t1 = datetime.datetime(2026, 12, 15, 1, 0)                 # martes
    got = parse_usage(sample, t1)
    assert [(u['name'], u['pct'], u['resets'], u['spent']) for u in got] == [
        ('Sesión actual', 61, 'hoy a las 2:30 a. m.', '3 h 41 min de 5 h'), ('Esta semana', 9, 'el lunes a las 4 p. m.', 'día 1 de 7'),
        ('Esta semana (solo Sonnet)', 88, 'el lunes a las 4 p. m.', '')], got
    det = usage_details('Last 24h · 242 requests · 9 sessions\n  90%  Start fresh when you switch tasks · run /clear\n'
                        "  24%  Turn off ccd_turn when you don't need it\n  5%  Algo nuevo · run /x\n  Top skills: /update-config 8%\n"
                        'Last 7d · 457 requests · 13 sessions\n  Top MCP servers: Claude Browser 16%')
    assert det[0]['requests'] == 242 and det[0]['sessions'] == 9 and det[1]['name'] == 'Últimos 7 días', det
    assert det[0]['tips'] == [(90, 'Conversaciones largas: empieza de cero al cambiar de tarea (/clear)'),
                              (24, 'ccd_turn siempre encendido: apágalo si no lo usas'), (5, 'Algo nuevo · /x')], det[0]['tips']
    assert det[0]['top'] == ['Habilidades: /update-config 8%'] and det[1]['top'] == ['Conexiones: Claude Browser 16%'], det
    assert nice_reset('Dec 16, 1pm', t1) == 'mañana a la 1 p. m.'
    assert nice_reset('Jan 2, 9am', t1) == 'el 2 de ene a las 9 a. m.'
    assert nice_reset('3:15pm', t1) == 'hoy a las 3:15 p. m.'
    assert nice_reset('raro', t1) == 'raro'
    assert parse_usage('nada') == [] and parse_usage(None) == []
    other = {'hooks': [{'type': 'command', 'command': 'otra-app.exe'}]}
    mixed = {'hooks': [{'type': 'command', 'command': 'otra-app.exe'}, {'type': 'command', 'command': 'x/claudecito.pyw --hook'}]}
    st = with_hooks({'model': 'opus', 'hooks': {'Stop': [other, mixed]}}, 'py claudecito.pyw --hook')
    assert st['model'] == 'opus' and len(st['hooks']['Stop']) == 3 and len(st['hooks']['PostToolUse']) == 1
    assert st['hooks']['Stop'][1] == other                  # quitó solo lo suyo del grupo mixto
    st = with_hooks(st, 'py claudecito.pyw --hook')
    assert len(st['hooks']['Stop']) == 3                    # instalar dos veces no duplica
    assert with_hooks(st, None) == {'model': 'opus', 'hooks': {'Stop': [other, other]}}
    assert with_hooks({'hooks': {'Stop': [mixed]}}, None) == {'hooks': {'Stop': [other]}}
    assert with_hooks({'hooks': {'Stop': [{'hooks': [{'command': 'claudecito --hook'}]}]}}, None) == {}
    assert ' ' not in short_path(os.path.abspath(__file__)) or ' ' in os.path.abspath(__file__)
    print('ok:', short(str(latest_session()), 200))


if __name__ == '__main__':
    if '--hook' in sys.argv:
        run_hook()
    elif '--install' in sys.argv or '--uninstall' in sys.argv:
        install_window('--install' in sys.argv)
    elif '--test' in sys.argv:
        _selftest()
    elif FROZEN and not installed_here():                       # primera vez que abres Claudecito.exe: se instala
        install_window(True)
    else:
        Claudecito()
