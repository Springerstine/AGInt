# AGInt floating shell (Tauri 2 + WebView2)

Thin Windows desktop chrome around the live hub at
`http://127.0.0.1:8080/#chat`. **Not Electron** — uses system WebView2 so we do
not ship a second Chromium next to Bonsai.

## Modes

| Mode | Behavior |
| --- | --- |
| Widget | ~420×640, frameless, always-on-top, `#chat?chrome=widget` |
| HUD | ~1100×800, frameless, loads `#chat` |
| Tray | Show widget / Show HUD / Show·hide / Quit |
| Hotkey | `Ctrl+Shift+A` toggles visibility |

When the hub is down, the bundled `fallback/index.html` explains to run
`./deploy`.

## Prerequisites (Windows)

1. [Rust](https://rustup.rs/) (`rustc`, `cargo` on PATH)
2. Visual Studio 2022 **Build Tools** with the **Desktop development with C++**
   workload (`link.exe` must exist)
3. WebView2 Runtime (preinstalled on Windows 11)

## Build

```powershell
cd $env:USERPROFILE\Developer\AGInt\desktop
npm install
npm run build
```

Release binary:

`desktop\src-tauri\target\release\agint-shell.exe`

## Run

With the hub up (`./deploy` from AGInt root):

```powershell
.\src-tauri\target\release\agint-shell.exe
```

Or set nothing special — `./deploy` calls `launchShell()` when the binary
exists. Disable with `AGINT_SHELL=0` or `AGINT_SKIP_DESKTOP=1`.

## Dev

```powershell
npm run dev
```

## Scope boundary

Window chrome lives here. Hub HUD tokens/components stay under
`skills/agint-hub-ui`. Do not invent Electron widgets inside the SPA skill.
