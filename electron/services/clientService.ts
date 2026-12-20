import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type {
  ClientConfig,
  ClientScanResult,
  DetectedFileEntry,
  DetectedFileRole,
  OverlayAddonId,
} from "../../src/shared/types";
import { configService } from "./configService";
import { logService } from "./logService";

const execFileAsync = promisify(execFile);

const COMMON_GW2_DIRS = [
  "C:\\Program Files\\Guild Wars 2",
  "C:\\Program Files (x86)\\Guild Wars 2",
  "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Guild Wars 2",
  "C:\\Games\\Guild Wars 2",
  "D:\\Games\\Guild Wars 2",
  "E:\\Games\\Guild Wars 2",
  "F:\\Games\\Guild Wars 2",
  "G:\\Games\\Guild Wars 2",
];

const COMMON_TACO_DIRS = [
  "F:\\Games\\GW2TacO",
  "C:\\Games\\GW2TacO",
  "D:\\Games\\GW2TacO",
  "E:\\Games\\GW2TacO",
];

const COMMON_BLISH_DIRS = [
  "F:\\Games\\Blish-HUD",
  "F:\\Games\\Blish HUD",
  "C:\\Games\\Blish-HUD",
  "C:\\Games\\Blish HUD",
  "D:\\Games\\Blish-HUD",
  "D:\\Games\\Blish HUD",
  "E:\\Games\\Blish-HUD",
  "E:\\Games\\Blish HUD",
];

function classifyFile(
  relativePath: string,
  fileName: string,
): { role: DetectedFileRole; note?: string } {
  const lower = fileName.toLowerCase();
  const relLower = relativePath.replace(/\\/g, "/").toLowerCase();

  if (lower === "gw2-64.exe" || lower === "gw2.exe") {
    return { role: "executable", note: "Guild Wars 2 client executable" };
  }
  if (lower === "d3d11.dll") {
    return {
      role: "arcdps-or-loader",
      note: "Active DX11 proxy DLL (ArcDPS, Raidcore Nexus, or gw2-addon-loader)",
    };
  }
  if (lower === "d3d11_chainload.dll") {
    return {
      role: "chainload",
      note: "Chainloaded DX11 proxy DLL used alongside Nexus",
    };
  }
  if (lower === "dxgi.dll") {
    return {
      role: "reshade-or-dxgi",
      note: "DXGI proxy DLL (typically ReShade or addon loader component)",
    };
  }
  if (lower === "d3d9.dll") {
    return {
      role: "legacy-d3d9",
      note: "Legacy DX9 proxy DLL (e.g., Gw2Hook or d912pxy). Non-functional on GW2 DX11.",
    };
  }
  if (relLower === "addons") {
    return { role: "addon-dir", note: "Addons directory" };
  }
  if (relLower === "addons/arcdps") {
    return { role: "arcdps-plugin-dir", note: "ArcDPS plugins directory" };
  }
  return { role: "unknown" };
}

function statIfExists(
  basePath: string,
  relativePath: string,
): DetectedFileEntry | null {
  const fullPath = path.join(basePath, relativePath);
  if (!fs.existsSync(fullPath)) return null;
  try {
    const stat = fs.statSync(fullPath);
    const fileName = path.basename(fullPath);
    const { role, note } = classifyFile(relativePath, fileName);
    return {
      relativePath: relativePath.replace(/\\/g, "/"),
      fileName,
      sizeBytes: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      role,
      note,
    };
  } catch {
    return null;
  }
}

async function queryRegistryGw2Path(): Promise<string | null> {
  if (process.platform !== "win32") return null;
  const keys = [
    "HKLM\\SOFTWARE\\ArenaNet\\Guild Wars 2",
    "HKLM\\SOFTWARE\\WOW6432Node\\ArenaNet\\Guild Wars 2",
  ];
  for (const key of keys) {
    try {
      const { stdout } = await execFileAsync(
        "reg",
        ["query", key, "/v", "Path"],
        { windowsHide: true },
      );
      const match = stdout.match(/Path\s+REG_SZ\s+(.+)/i);
      if (match?.[1]) {
        const rawPath = match[1].trim();
        const dir = rawPath.toLowerCase().endsWith(".exe")
          ? path.dirname(rawPath)
          : rawPath;
        if (fs.existsSync(dir)) return dir;
      }
    } catch {
      // Registry key missing or inaccessible.
    }
  }
  return null;
}

export function detectOverlayPaths(): Partial<Record<OverlayAddonId, string>> {
  const found: Partial<Record<OverlayAddonId, string>> = {};
  for (const dir of COMMON_TACO_DIRS) {
    if (fs.existsSync(path.join(dir, "GW2TacO.exe"))) {
      found.gw2taco = dir;
      break;
    }
  }
  for (const dir of COMMON_BLISH_DIRS) {
    if (fs.existsSync(path.join(dir, "Blish HUD.exe"))) {
      found["blish-hud"] = dir;
      break;
    }
  }
  return found;
}

export const clientService = {
  async detectCandidates(): Promise<{
    candidates: string[];
    overlayPaths: Partial<Record<OverlayAddonId, string>>;
  }> {
    const seen = new Set<string>();
    const candidates: string[] = [];

    const regPath = await queryRegistryGw2Path();
    if (regPath) {
      const key = regPath.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push(regPath);
      }
    }

    for (const dir of COMMON_GW2_DIRS) {
      const hasExe =
        fs.existsSync(path.join(dir, "Gw2-64.exe")) ||
        fs.existsSync(path.join(dir, "Gw2.exe"));
      if (hasExe) {
        const key = dir.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          candidates.push(dir);
        }
      }
    }

    return {
      candidates,
      overlayPaths: detectOverlayPaths(),
    };
  },

  scan(installPathInput?: string): ClientScanResult {
    const config = configService.load();
    const installPath = (installPathInput ?? config.client.installPath).trim();
    const warnings: string[] = [];

    if (!installPath || !fs.existsSync(installPath)) {
      const client: ClientConfig = {
        installPath,
        exeName: "Gw2-64.exe",
        binFolder: "bin64",
        isValid: false,
        lastValidatedAt: new Date().toISOString(),
        detectedFiles: [],
      };
      if (installPathInput !== undefined) {
        configService.save({ ...config, client });
      }
      if (installPath) {
        warnings.push(`Directory does not exist: ${installPath}`);
      }
      return {
        client,
        warnings,
        detectedOverlayPaths: detectOverlayPaths(),
      };
    }

    const has64 = fs.existsSync(path.join(installPath, "Gw2-64.exe"));
    const has32 = fs.existsSync(path.join(installPath, "Gw2.exe"));
    const exeName = has64 ? "Gw2-64.exe" : has32 ? "Gw2.exe" : "Gw2-64.exe";
    const binFolder = fs.existsSync(path.join(installPath, "bin64"))
      ? "bin64"
      : fs.existsSync(path.join(installPath, "bin"))
        ? "bin"
        : "bin64";
    const isValid = has64 || has32;

    if (!isValid) {
      warnings.push(
        "Could not find Gw2-64.exe (or Gw2.exe) in the selected directory.",
      );
    }

    const inspectList = [
      exeName,
      "d3d11.dll",
      "d3d11_chainload.dll",
      "dxgi.dll",
      "d3d9.dll",
      path.join(binFolder, "d3d9.dll"),
      path.join(binFolder, "dxgi.dll"),
      path.join(binFolder, "cef", "dxgi.dll"),
      "addonLoader.dll",
      "addons",
      path.join("addons", "arcdps"),
    ];

    const detectedFiles: DetectedFileEntry[] = [];
    for (const rel of inspectList) {
      const entry = statIfExists(installPath, rel);
      if (entry) detectedFiles.push(entry);
    }

    const hasLegacyD3d9 = detectedFiles.some((f) => f.role === "legacy-d3d9");
    if (hasLegacyD3d9) {
      warnings.push(
        "Legacy d3d9.dll detected (likely Gw2Hook or d912pxy). GW2 now runs DX11 natively, so d3d9.dll proxies no longer work.",
      );
    }

    const hasLegacyLoader = detectedFiles.some(
      (f) => f.fileName.toLowerCase() === "addonloader.dll",
    );
    if (hasLegacyLoader) {
      warnings.push(
        "Legacy gw2-addon-loader (addonLoader.dll) detected. Consider migrating to Raidcore Nexus or standalone ArcDPS.",
      );
    }

    const client: ClientConfig = {
      installPath,
      exeName,
      binFolder,
      isValid,
      lastValidatedAt: new Date().toISOString(),
      detectedFiles,
    };

    configService.save({ ...config, client });
    logService.info(
      "client",
      `Scanned GW2 path "${installPath}" (valid=${isValid}, files=${detectedFiles.length})`,
    );

    return {
      client,
      warnings,
      detectedOverlayPaths: detectOverlayPaths(),
    };
  },

  backupLegacyD3d9(): { ok: boolean; message: string } {
    const config = configService.load();
    const { installPath, binFolder } = config.client;
    if (!installPath || !config.client.isValid) {
      return {
        ok: false,
        message: "Configure a valid GW2 install path first.",
      };
    }

    const candidates = [
      path.join(installPath, "d3d9.dll"),
      path.join(installPath, binFolder, "d3d9.dll"),
    ];

    const found = candidates.filter((p) => fs.existsSync(p));
    if (found.length === 0) {
      return { ok: true, message: "No legacy d3d9.dll files found." };
    }

    const backupSuffix = `.bak-${Date.now()}`;
    const moved: string[] = [];
    for (const filePath of found) {
      const backupPath = `${filePath}${backupSuffix}`;
      fs.renameSync(filePath, backupPath);
      moved.push(path.basename(backupPath));
      logService.info(
        "client",
        `Backed up legacy file ${filePath} -> ${backupPath}`,
      );
    }

    return {
      ok: true,
      message: `Moved ${found.length} legacy d3d9.dll file(s) to backup (${moved.join(", ")}).`,
    };
  },
};
