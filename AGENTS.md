# AGENTS.md

## Commands

- `bun run dev` — start Vite dev server + Electron app
- `bun run typecheck` — run `bun check`
- `bun run format` — run `bun fmt src electron vite.config.ts`
- `bun run lint` — run `bun lint --no-script src electron vite.config.ts`
- `bun run build` — runs `prebuild` (`typecheck`, `format`, `lint`), then `tsc && vite build && electron-builder`
- `bun run preview` — preview built renderer

## Layout

- `electron/main.ts` — Electron main process lifecycle and window setup
- `electron/preload.ts` — typed `contextBridge` exposing `window.gw2Manager`
- `electron/ipc/registerHandlers.ts` — IPC handlers and progress event broadcasting
- `electron/services/configService.ts` — atomic JSON config persistence (`userData/config.json`)
- `electron/services/logService.ts` — bounded in-memory + file-backed app logger
- `electron/services/clientService.ts` — GW2 path detection, validation, and DLL/conflict scan
- `electron/services/addonCatalog.ts` — static manifests (`nexus`, `arcdps`, `arcdps-bhud`, `blish-hud`, `gw2taco`)
- `electron/services/addonService.ts` — update checks, zip-slip-safe install, enable/disable staging, uninstall, external folder linking
- `electron/services/accountService.ts` — multi-account CRUD and isolated `Local.dat` / `GFXSettings.xml` helpers
- `electron/services/launcherService.ts` — launching `Gw2-64.exe` (normal / `-shareArchive`) and companion overlays
- `src/shared/types.ts` — shared TypeScript types and Zod schemas
- `src/shared/ipc.ts` — IPC channel names and `Gw2ManagerApi` bridge contract
- `src/shared/launchArgs.ts` — pure launch argument builder
- `src/components/` — shared UI layout and components
- `electron/services/mutexHelper.ts` — Windows `AN-Mutex-Window-Guild Wars 2` handle parser and Sysinternals `handle64.exe` adapter
- `electron/services/diagnosticsService.ts` — runtime info, live process status, DLL SHA-256 inspector, exportable diagnostic bundle
- `electron/services/markerPackService.ts` — zip-slip-safe backup/restore for GW2TacO (`POIs/`, `UI/`) and Blish HUD (`markers/`, `Settings/`)
- `electron/services/gw2ApiService.ts` — optional per-account read-only GW2 API key storage encrypted via Electron `safeStorage`
- `src/pages/` — `ClientPage`, `AddonsPage`, `AccountsPage`, `DiagnosticsPage`, `SettingsPage`
- `.github/workflows/ci.yml` — Windows CI checks (format check, lint, typecheck, Vite/Electron build)

## Conventions

- All imports stay at the top of the module (no inline imports).
- Use exhaustive `switch` statements with a `never` check on discriminated unions/enums.
- Never expose raw `ipcRenderer` or Node APIs to the renderer; route all privileged ops through `window.gw2Manager`.
- Never store plaintext GW2 account passwords in `config.json`.
- Never store plaintext GW2 API keys in `config.json`; use `gw2ApiService` backed by Electron `safeStorage`.
- Keep changes small, typed, and compatible with `strict: true`, `noUnusedLocals`, and `noUnusedParameters`.

## Gotchas

- `megai2/d912pxy` is archived (May 2025, DX9 obsolete) and intentionally excluded.
- `Krappa322/arcdps_healing_stats` is intentionally excluded per user decision.
- `Gw2Hook` (`d3d9.dll`) is DX9-only and does not work on GW2's native DX11 client; detect and warn only.
- `package.json` uses Bun 1.5 built-in `bun check`, `bun fmt`, and `bun lint` on `prebuild`.
- `zod` v4 is installed (`z.record(z.string(), schema)` requires two arguments).
- Only one DLL can occupy `d3d11.dll` next to `Gw2-64.exe`; Nexus chainloads `d3d11_chainload.dll` or loads ArcDPS from `addons/arcdps.dll`.
- GW2 with `-shareArchive` cannot write to `Local.dat` or patch the game; use normal launch for patching or credential/settings updates.
- PowerShell on Windows does not support POSIX `ls -la`.

## Current work

See [ROADMAP.md](ROADMAP.md) under `## Now`.

## Learned preferences

- Skip `megai2/d912pxy` and `Krappa322/arcdps_healing_stats`.
- Build with modern Electron security defaults and preserve existing user overlay data (`POIs/`, XML/CSS configs, Blish HUD settings).

## Learned workspace facts

- Workspace: `e:\repos\GuildWars2-Manager` (Electron 45.8, React 19.3, Vite 8.4, TypeScript 5.2, Bun 1.5).
- Local reference directories reviewed: `E:\repos\GW2-Addon-Manager`, `E:\repos\Blish-HUD`, `E:\repos\arcdps-bhud`, `F:\Games\GW2TacO`, `F:\Games\Gw2Hook`.
