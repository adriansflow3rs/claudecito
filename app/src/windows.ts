// Tus ventanas, vistas desde un PowerShell que queda abierto y cada 400 ms cuenta qué se ve en pantalla:
// si hay algo en pantalla completa, cuál ventana está activa y los rectángulos de las ventanas de verdad.
import { spawn, ChildProcess } from 'child_process';

export interface Rect { x: number; y: number; width: number; height: number }
export interface Win extends Rect { id: number }
export interface Snapshot { full: boolean; fg: number; wins: Win[] }

const CS = String.raw`
using System; using System.Text; using System.Runtime.InteropServices;
public static class CW {
  public delegate bool P(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Ri, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MI { public int cb; public R mon; public R work; public int flags; }
  [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MI i);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out R v, int s);
  public static void Init() { try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { } }   // pixeles reales
  static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static string Snap(uint me) {
    IntPtr fg = GetForegroundWindow();
    bool full = false;
    if (fg != IntPtr.Zero && Pid(fg) != me) {
      var c = new StringBuilder(64); GetClassName(fg, c, 64);
      string k = c.ToString();
      if (k != "Progman" && k != "WorkerW" && k != "Shell_TrayWnd") {           // el escritorio no cuenta
        R r; GetWindowRect(fg, out r);
        var mi = new MI(); mi.cb = Marshal.SizeOf(mi);
        GetMonitorInfo(MonitorFromWindow(fg, 2), ref mi);
        full = r.L <= mi.mon.L && r.T <= mi.mon.T && r.Ri >= mi.mon.Ri && r.B >= mi.mon.B;
      }
    }
    var sb = new StringBuilder((full ? "1" : "0") + "|" + fg.ToInt64() + "|");
    EnumWindows((h, l) => {                                                      // de la de más arriba a la de más abajo
      if (!IsWindowVisible(h) || IsIconic(h) || GetWindowTextLength(h) == 0 || Pid(h) == me) return true;
      int cloaked; DwmGetWindowAttribute(h, 14, out cloaked, 4);                 // ventanas "fantasma" de Windows 11
      if (cloaked != 0) return true;
      if (IsZoomed(h)) return false;                                             // una maximizada tapa todo lo de atrás
      R r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) GetWindowRect(h, out r);   // sin el borde invisible
      if (r.Ri - r.L > 300 && r.B - r.T > 200) sb.Append(h.ToInt64() + "," + r.L + "," + r.T + "," + r.Ri + "," + r.B + ";");
      return true;
    }, IntPtr.Zero);
    return sb.ToString();
  }
}`;

const PS = `Add-Type -TypeDefinition @'\n${CS}\n'@\n[CW]::Init()\n` +
  `try { while ($true) { [Console]::Out.WriteLine([CW]::Snap(${process.pid})); [Console]::Out.Flush(); Start-Sleep -Milliseconds 400 } } catch { exit }`;

/** "1|fg|id,l,t,r,b;..." → Snapshot, en pixeles de pantalla. */
export function parseSnap(line: string): Snapshot | null {
  const [full, fg, list] = line.trim().split('|');
  if (list === undefined || !/^[01]$/.test(full)) return null;
  const wins = list.split(';').filter(Boolean).map((w) => {
    const [id, l, t, r, b] = w.split(',').map(Number);
    return { id, x: l, y: t, width: r - l, height: b - t };
  }).filter((w) => [w.id, w.x, w.y, w.width, w.height].every(Number.isFinite));
  return { full: full === '1', fg: Number(fg), wins };
}

/** Lo deja corriendo y llama a cb con cada foto nueva. Devuelve el proceso para cerrarlo al salir. */
export function watchWindows(cb: (s: Snapshot) => void): ChildProcess {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let buf = '';
  p.stdout!.setEncoding('utf8').on('data', (d: string) => {
    buf += d;
    const lines = buf.split('\n'); buf = lines.pop()!;
    const snap = parseSnap(lines[lines.length - 1] || '');                     // solo importa la última
    if (snap) cb(snap);
  });
  return p;
}
