# ROADMAP

Roadmap for **Guild Wars 2 Manager** (`electron-vite` + React 19 + TypeScript).

## Now (v0.3 Verification & Smoke Test)

- [ ] Smoke-test v0.3 features in `bun run dev` (ReShade DX11/DXVK detection, `POIs/` backup & restore, encrypted GW2 API key modal)

## Later (v0.4 - Release Polish & Localization)

- [ ] Optional Windows NSIS release workflow (tag-triggered artifact upload / code signing when cert is available)
- [ ] Optional remote addon catalog sync with signature verification
- [ ] UI localization (EN/DE/FR/ES)
- [ ] Optional ReShade/DXVK guided documentation links and profile import/export helpers

## Done

- [x] Initial repository template (`electron-vite`, React 19, Vite 8, Electron 45, Bun scripts)
- [x] Review reference repos and decide scope (skip `megai2/d912pxy` and `Krappa322/arcdps_healing_stats`; flag `Gw2Hook` as legacy DX9-only)
- [x] Harden Electron IPC bridge (`window.gw2Manager`) with `contextIsolation: true` and `nodeIntegration: false`
- [x] Implement `configService` (atomic JSON persistence with `zod` schema validation and backup on corruption)
- [x] Implement `clientService` (auto-detect GW2 path, validate `Gw2-64.exe`/`bin64`, scan DLLs and flag `d3d9.dll`/conflicts)
- [x] Implement `addonCatalog` + `addonService` for ArcDPS, `arcdps-bhud`, Blish HUD, GW2TacO, and Raidcore Nexus manifest support (install, link existing folder, update, enable/disable, uninstall, preserve `POIs/` & user configs)
- [x] Implement `accountService` + `launcherService` (multi-account CRUD, isolated `Local.dat`, normal vs `-shareArchive` launch modes, companion overlays)
- [x] Build React 19 desktop UI with Client, Addons, Accounts, and Settings views
- [x] Custom app icon (`build/icon.ico`, `build/icon.png`, `public/icon.png`), clean lint config (ignore `dist-electron/`), and Vite `import.meta.dirname` fix
- [x] v0.2: Automatic standalone ArcDPS -> Raidcore Nexus migration (`d3d11.dll` -> `addons/arcdps.dll` and `d3d11_chainload.dll`)
- [x] v0.2: Windows GW2 mutex release adapter (`mutexHelper.ts` using optional Sysinternals `handle64.exe`)
- [x] v0.2: Per-account `GFXSettings.xml` profiles, account file health indicators, and `Local.dat` template copy workflow
- [x] v0.2: GitHub API ETag caching (`If-None-Match` / `304`), download retries, `AbortController` cancel, and checksum verification badges
- [x] v0.2: Diagnostics page (runtime info, live processes, mutex status, DLL SHA-256 inspector, sanitized bundle export)
- [x] v0.3: Standard DX11 ReShade (`dxgi.dll`) & DXVK (`dxvk.conf` / `.dxvk-cache`) detection and safe `dxgi.dll` enable/disable toggle
- [x] v0.3: GW2TacO (`POIs/`, `UI/`) & Blish HUD (`markers/`, `Settings/`) zip-slip-safe marker pack backup and restore
- [x] v0.3: Optional per-account read-only GW2 API key integration encrypted via Electron `safeStorage`
- [x] v0.3: GitHub Actions CI workflow (`.github/workflows/ci.yml`) and Windows NSIS installer polish (`electron-builder.json5`)
