<p align="center">
  <img src="docs/img/banner.png" alt="Claudecito, a desktop companion for Claude Code" width="100%">
</p>

<p align="center">
  <a href="https://github.com/adriansflow3rs/claudecito/releases/latest"><img alt="Download for Windows" src="https://img.shields.io/badge/download-Windows-d97757?style=flat-square"></a>
  <a href="https://adriansflow3rs.github.io/claudecito/"><img alt="Live demo" src="https://img.shields.io/badge/live-demo-1f1e1d?style=flat-square"></a>
  <img alt="Python 3" src="https://img.shields.io/badge/python-3-3776ab?style=flat-square">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-73726c?style=flat-square"></a>
</p>

**Claudecito** brings the Claude Code mascot out of the terminal and onto your desktop. While Claude works on a long task, you can work in other windows: Claudecito shows what Claude is doing, tells you the moment it needs your permission, and keeps your plan usage in sight.

It is built entirely on Claude Code hooks and the `claude` CLI. Nothing in Claude Code needs to change.

> [!NOTE]
> A concept proposal by a Claude Code user, with a working Windows prototype. Not an official Anthropic product. The interface is in Spanish or English.

<p align="center">
  <img src="docs/img/claudecito.gif" alt="Claudecito shows Claude editing a file, then a permission request for npm install stripe, celebrates when Claude is done, and climbs a window" width="608">
</p>

## See it

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/img/permission_dark.png">
        <img src="docs/img/permission_light.png" alt="Claudecito showing a permission request: Claude wants to run npm install stripe --save">
      </picture>
      <p><b>Permission requests</b><br>When Claude Code asks for permission, Claudecito stops and shows what Claude wants to do, with the exact command. You still answer in Claude Code: it never approves anything.</p>
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/img/usage_dark.png">
        <img src="docs/img/usage_light.png" alt="Usage window with the current session, this week and what is using it up">
      </picture>
      <p><b>Your usage</b><br>Current session and week, when each resets, and what is using it up, read from <code>/usage</code> at no token cost. It warns you once past 80%.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/img/chat_dark.png">
        <img src="docs/img/chat_light.png" alt="Chat with Claudecito, which remembers the project you were working on">
      </picture>
      <p><b>Remembers what you are building</b><br>It reads your local Claude Code sessions and tells you where you left off. Double-click it to chat; answers come from your own Claude Code.</p>
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/img/live_dark.png">
        <img src="docs/img/live_light.png" alt="Claudecito with a live label: editando carrito.py">
      </picture>
      <p><b>Live activity</b><br>A label above its head shows what Claude is doing right now: editing a file, running the tests, searching the web. It jumps when Claude finishes and claps for commits and passing tests.</p>
    </td>
  </tr>
</table>

## It gets to know you

Claudecito is not a generic assistant. Little by little, it learns what you like, and uses it to take care of you:

- **Your music.** It notices what you play on Spotify or YouTube Music and asks what helps you focus and what relaxes you.
- **Your series and movies.** It asks what you are watching and which movies you love, and notices the shows you open on Crunchyroll, Disney+, Prime Video or Max.
- **Your streamers and YouTubers.** It asks who you follow and notices the Twitch streams you watch.
- **Your little things.** How you take your coffee, your favorite snack, what you like to do on breaks, when you work best.

Then it **suggests good things to do**, at the right moment:

- After a long stretch without a pause, it offers a break made for you: an episode of your series, a stream, your music, a short walk, or 5 minutes of guided breathing.
- At the end of a long day, it proposes a plan for the evening, like a movie similar to the ones you love, with a few words on why you would enjoy it.

It asks at most a few questions a day, you can skip any of them, and "Lo que sé de ti" shows everything it knows, with a button to forget it all. It all stays on your computer.

## Playful, never in the way

- **Lives on your desktop.** It walks, climbs the sides of any window like a little spider, hangs there and jumps down. It chases your mouse, plays with a ball, watches a butterfly, and gets dizzy after a big fall. Stroke it with the mouse and it blushes.
- **Each click is different.** A single click makes it react and tell you one useful thing: what Claude is doing, your usage, your next task.
- **Gets out of the way.** Its speech bubbles wait while one of its windows is open and never overlap. It hides when a game, video or presentation is in full screen, and **Do not disturb** keeps it quiet for 15 minutes, 30 minutes, 1 hour or 2 hours. Claude's permission requests still show.
- **Your way.** Settings for how much it moves and talks, climbing, playing with your mouse, optional sounds, outfits and language. It wears a Santa hat in December and headphones while your music plays.
- **Celebrates with you.** Small achievements for commits in a day and days in a row building with Claude.
- **Remembers your episode.** When the page title says it, it knows where you left off in your series and suggests the next one.
- **Spanish or English**, following Windows or your choice in Settings. It also follows the Windows light or dark theme and works across several monitors.

## Try it

**Windows, no Python needed**

1. Download `Claudecito-Windows.zip` from the [latest release](https://github.com/adriansflow3rs/claudecito/releases/latest).
2. Right-click the zip and choose **Extract All**, then open `Claudecito.exe` from the extracted folder. The first run installs it. Opening it from inside the zip does not work, because the app needs the files next to it.
3. Open a new Claude Code session.

The exe is not signed yet, so Windows may show "Windows protected your PC". Choose **More info**, then **Run anyway**.

**From source**

With Python 3 installed, run `install.bat`. To remove it, run `uninstall.bat`. `python claudecito.pyw --test` runs the self-checks.

Claude Code must be installed and signed in.

## How it works

```mermaid
flowchart LR
    A[Claude Code] -- "hook: prompt, tool use,<br/>permission, stop" --> B["claudecito.pyw --hook<br/>(async, no wait)"]
    B -- "one JSON line" --> C[(~/.claudecito-events.jsonl)]
    C -- "read every second" --> D[Claudecito on your desktop]
    D -- "claude -p, /usage" --> A
```

- The installer adds its own hooks to `~/.claude/settings.json`, keeps every other hook, and backs the file up first. The uninstaller removes only its own.
- Hooks are `async`, so Claude Code never waits for Claudecito.
- Hooks only observe. Claudecito never answers a permission prompt.

## Privacy

Everything stays on your computer. What Claudecito learns about you is saved in `~/.claudecito.json`, and AI features go through your own Claude Code. There is no other server or API key.

## Why it could belong in Claude Code

- **Fewer windows to watch.** Long tasks can run while you do something else, and permission prompts don't sit unanswered.
- **Usage without commands.** Plan limits are visible before they become a surprise.
- **A companion that knows you.** The Claude Code character keeps people company through the day, learns their tastes, and suggests breaks they actually want, without noisy notifications.
- **Easy to integrate.** Everything it needs already exists: hooks and the CLI.

## Project layout

| Path | What it is |
| --- | --- |
| `claudecito.pyw` | The whole app: one Python file with tkinter, no extra dependencies |
| `install.bat`, `uninstall.bat` | Install or remove the source version |
| `docs/` | The pitch page with an interactive demo, published with GitHub Pages |

## License

The code is under the [MIT License](LICENSE). The Claude Code character and the Claude name belong to Anthropic and are not covered by this license.
