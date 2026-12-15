# Claudecito

A desktop companion for Claude Code. The Claude Code mascot leaves the terminal, lives on your Windows desktop, and tells you what Claude is doing while you work in other windows.

> Concept proposal by a Claude Code user. Not an official Anthropic product. The Claude Code character belongs to Anthropic.

![Chat](presentacion/img/chat.png) ![Usage](presentacion/img/uso.png)

## What it does

- **Shows what Claude is doing, live.** A small label above its head reads what Claude is doing right now ("editando carrito.py", "corriendo los tests"), taken from Claude Code hooks. The interface is in Spanish.
- **Shows permission requests.** When Claude Code asks for permission, Claudecito stops and shows what Claude wants to do and the exact command, in a speech bubble. It never approves or denies anything: you answer in Claude Code.
- **Reacts to your work.** It jumps when Claude finishes, waves when Claude needs you, and claps for commits and passing tests.
- **Shows your Claude usage.** Current session, this week, when each one resets, and what is using it up, from `/usage`. It warns you once past 80%.
- **Remembers what you are building.** It reads your local Claude Code sessions and tells you where you left off. Double-click it to chat; it answers through your own Claude Code.
- **Looks like part of Claude.** Claude's spark, serif text when Claudecito talks, light and dark themes that follow Windows.
- **Takes care of you without nagging.** Morning plan, short breaks, music or a 5-minute guided breathing session after long stretches.

## How it connects to Claude Code

1. Claude Code runs a hook when it receives a prompt, uses a tool, asks for permission, and stops.
2. The hook (`claudecito.pyw --hook`, async) appends one short JSON line to `~/.claudecito-events.jsonl`.
3. Claudecito reads that file every second and reacts.

The installer only adds its own hooks to `~/.claude/settings.json`, keeps every other hook, and backs the file up first.

## Try it (Windows)

- **No Python needed:** download `Claudecito-Windows.zip` from the Releases page, unzip it, and open `Claudecito.exe`. The first run installs it. Windows may show "Windows protected your PC" because the exe is not signed: choose "More info", then "Run anyway".
- **From source:** with Python 3 installed, double-click `Instalar Claudecito.bat`. To remove it, use `Desinstalar Claudecito.bat`.

Then open a new Claude Code session. Claude Code must be installed and signed in.

## Privacy

Everything stays on your PC. What Claudecito learns about you is saved in `~/.claudecito.json`. AI features go through your own Claude Code (`claude -p`); there is no other API key or server.

## Project

- `claudecito.pyw`: the whole app, one Python file with tkinter. `python claudecito.pyw --test` runs its self-checks.
- `presentacion/`: the pitch page with an interactive demo (Spanish).

---

## En español

Claudecito es una mascota de escritorio para Claude Code: te muestra en vivo qué hace Claude, te cuenta cuándo te pide permiso, te enseña tu uso de Claude, recuerda qué estás construyendo y te cuida mientras trabajas. Para probarlo, descarga `Claudecito-Windows.zip` en Releases y abre `Claudecito.exe`.
