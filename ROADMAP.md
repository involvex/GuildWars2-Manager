# ROADMAP

Roadmap for **Guild Wars 2 Manager** (`electron-vite` + React 19 + TypeScript).

## Now (v0.1 - MVP Core)

- [ ] Smoke-test the built desktop UI in `bun run dev` against a real GW2 client path and `F:\Games\GW2TacO`

## Next (v0.2 - Ecosystem and Multi-Client Hardening)

- [ ] Automatic standalone ArcDPS -> Raidcore Nexus migration (`d3d11.dll` -> `addons/arcdps.dll` and `d3d11_chainload.dll`)
- [ ] Windows GW2 mutex release helper (`AN-Mutex-Window-Guild Wars 2`) for seamless concurrent multi-account launches
- [ ] Per-account `GFXSettings.xml` profiles and `Local.dat` manifest sync workflow (patch once, sync across accounts)
- [ ] GitHub API ETag caching, download retry/cancel, and SHA-256/MD5 checksum verification badge in UI
- [ ] Diagnostics panel (running process monitor, DLL hash/version inspector, exportable log bundle)

## Later (v0.3 - Quality of Life and Packaging)

- [ ] Optional standard DX11 ReShade (`dxgi.dll`) detection/management as the modern replacement for legacy Gw2Hook
- [ ] Optional DXVK (DX11-to-Vulkan) profile support as the modern replacement for archived `d912pxy`
- [ ] GW2TacO / Blish HUD marker pack management helpers (safe backup/restore for `POIs/`)
- [ ] Optional read-only GW2 API key integration encrypted via Electron `safeStorage`
- [ ] CI workflow and Windows NSIS installer polish / release automation
- [ ] Optional remote addon catalog sync and localization (EN/DE/FR/ES)

## Done

- [x] Initial repository template (`electron-vite`, React 19, Vite 8, Electron 45, Bun scripts)
- [x] Review reference repos and decide scope (skip `megai2/d912pxy` and `Krappa322/arcdps_healing_stats`; flag `Gw2Hook` as legacy DX9-only)
- [x] Harden Electron IPC bridge (`window.gw2Manager`) with `contextIsolation: true` and `nodeIntegration: false`
- [x] Implement `configService` (atomic JSON persistence with `zod` schema validation and backup on corruption)
- [x] Implement `clientService` (auto-detect GW2 path, validate `Gw2-64.exe`/`bin64`, scan DLLs and flag `d3d9.dll`/conflicts)
- [x] Implement `addonCatalog` + `addonService` for ArcDPS, `arcdps-bhud`, Blish HUD, GW2TacO, and Raidcore Nexus manifest support (install, link existing folder, update, enable/disable, uninstall, preserve `POIs/` & user configs)
- [x] Implement `accountService` + `launcherService` (multi-account CRUD, isolated `Local.dat`, normal vs `-shareArchive` launch modes, companion overlays)
- [x] Build React 19 desktop UI with Client, Addons, Accounts, and Settings views
- [x] Verify `typecheck`, `lint`, `format`, `tsc --noEmit`, `vite build`, and helper tests (launch args credential stripping, `POIs/` preservation, zip-slip rejection)
