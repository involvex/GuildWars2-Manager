import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { app } from "electron";
import type {
  DetectedFileRole,
  DiagnosticsSnapshot,
  DllInspectionEntry,
} from "../../src/shared/types";
import { configService } from "./configService";
import { hashFile, isImageRunning } from "./fsSafety";
import { launcherService } from "./launcherService";
import { logService } from "./logService";
import { mutexHelper } from "./mutexHelper";

function getRole(relativePath: string): DetectedFileRole {
  const lower = relativePath.replace(/\\/g, "/").toLowerCase();
  if (lower.endsWith("d3d11.dll") || lower.endsWith("arcdps.dll")) {
    return "arcdps-or-loader";
  }
  if (lower.endsWith("d3d11_chainload.dll")) return "chainload";
  if (lower.endsWith("dxgi.dll")) return "reshade-or-dxgi";
  if (lower.endsWith("d3d9.dll")) return "legacy-d3d9";
  if (lower.includes("arcdps_bhud.dll")) return "arcdps-plugin-dir";
  return "unknown";
}

function inspectDll(baseDir: string, relativePath: string): DllInspectionEntry {
  const fullPath = baseDir ? path.join(baseDir, relativePath) : "";
  const normalized = relativePath.replace(/\\/g, "/");
  if (!baseDir || !fs.existsSync(fullPath)) {
    return {
      relativePath: normalized,
      exists: false,
      sizeBytes: 0,
      modifiedAt: null,
      sha256: null,
      role: getRole(normalized),
    };
  }

  try {
    const stat = fs.statSync(fullPath);
    return {
      relativePath: normalized,
      exists: true,
      sizeBytes: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      sha256:
        stat.size <= 64 * 1024 * 1024 ? hashFile(fullPath, "sha256") : null,
      role: getRole(normalized),
    };
  } catch {
    return {
      relativePath: normalized,
      exists: false,
      sizeBytes: 0,
      modifiedAt: null,
      sha256: null,
      role: getRole(normalized),
    };
  }
}

export const diagnosticsService = {
  async getSnapshot(): Promise<DiagnosticsSnapshot> {
    const config = configService.load();
    const { installPath, binFolder, exeName, isValid } = config.client;

    const inspectTargets = [
      "d3d11.dll",
      "d3d11_chainload.dll",
      "dxgi.dll",
      "d3d9.dll",
      "addons/arcdps.dll",
      "addons/arcdps/arcdps_bhud.dll",
      `${binFolder}/arcdps_bhud.dll`,
      `${binFolder}/d3d9.dll`,
    ];

    const [gw2Running, blishRunning, tacoRunning] = await Promise.all([
      isImageRunning(exeName),
      isImageRunning("Blish HUD.exe"),
      isImageRunning("GW2TacO.exe"),
    ]);

    return {
      generatedAt: new Date().toISOString(),
      platform: process.platform,
      release: os.release(),
      arch: process.arch,
      versions: {
        electron: process.versions.electron,
        node: process.versions.node,
        chrome: process.versions.chrome,
      },
      userDataPath: app.getPath("userData"),
      configPath: configService.getPath(),
      clientValid: isValid,
      clientPath: installPath,
      loaderMode: config.preferences.loaderMode,
      mutexHelper: mutexHelper.getStatus(),
      liveProcesses: {
        gw2: gw2Running,
        blishHud: blishRunning,
        gw2Taco: tacoRunning,
      },
      trackedProcesses: launcherService.listRunning(),
      dlls: inspectTargets.map((rel) => inspectDll(installPath, rel)),
      recentLogs: logService.getAll().slice(0, 150),
    };
  },

  async exportBundle(destPath: string): Promise<void> {
    const snapshot = await this.getSnapshot();
    const config = configService.load();
    const bundle = {
      snapshot,
      addons: config.addons,
      accountCount: config.accounts.length,
      preferences: config.preferences,
    };
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, JSON.stringify(bundle, null, 2), "utf8");
    logService.info(
      "diagnostics",
      `Exported diagnostics bundle to ${destPath}`,
    );
  },
};
