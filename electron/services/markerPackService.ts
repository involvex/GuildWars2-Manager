import fs from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";
import { app } from "electron";
import type { MarkerBackupEntry, OverlayAddonId } from "../../src/shared/types";
import { configService } from "./configService";
import {
  extractZipSafe,
  isImageRunning,
  isPathInside,
  listFilesRecursive,
} from "./fsSafety";
import { logService } from "./logService";

function getBackupsDir(addonId: OverlayAddonId): string {
  return path.join(app.getPath("userData"), "marker-backups", addonId);
}

function getBackupTargets(
  addonId: OverlayAddonId,
  installPath: string,
): Array<{ relativeDir: string; fullPath: string }> {
  switch (addonId) {
    case "gw2taco": {
      const targets = ["POIs", "UI"];
      return targets
        .map((rel) => ({
          relativeDir: rel,
          fullPath: path.join(installPath, rel),
        }))
        .filter((t) => fs.existsSync(t.fullPath));
    }
    case "blish-hud": {
      const candidates = [
        { relativeDir: "markers", fullPath: path.join(installPath, "markers") },
        {
          relativeDir: "Settings",
          fullPath: path.join(installPath, "Settings"),
        },
      ];
      return candidates.filter((t) => fs.existsSync(t.fullPath));
    }
    default: {
      const exhaustive: never = addonId;
      throw new Error(`Unhandled overlay addon id: ${String(exhaustive)}`);
    }
  }
}

function getOverlayExecutable(addonId: OverlayAddonId): string {
  switch (addonId) {
    case "gw2taco":
      return "GW2TacO.exe";
    case "blish-hud":
      return "Blish HUD.exe";
    default: {
      const exhaustive: never = addonId;
      throw new Error(`Unhandled overlay addon id: ${String(exhaustive)}`);
    }
  }
}

function sanitizeBackupFileName(fileName: string): string {
  const base = path.basename(fileName);
  if (
    !base ||
    base !== fileName ||
    base.includes("..") ||
    !base.toLowerCase().endsWith(".zip")
  ) {
    throw new Error(`Invalid backup file name: ${fileName}`);
  }
  return base;
}

function readBackupEntry(
  addonId: OverlayAddonId,
  filePath: string,
): MarkerBackupEntry | null {
  try {
    const stat = fs.statSync(filePath);
    const fileName = path.basename(filePath);
    let fileCount = 0;
    try {
      const zip = new AdmZip(filePath);
      fileCount = zip.getEntries().filter((e) => !e.isDirectory).length;
    } catch {
      fileCount = 0;
    }
    return {
      id: `${addonId}:${fileName}`,
      addonId,
      fileName,
      filePath,
      createdAt: stat.mtime.toISOString(),
      sizeBytes: stat.size,
      fileCount,
    };
  } catch {
    return null;
  }
}

export const markerPackService = {
  getBackupDir(addonId: OverlayAddonId): string {
    const dir = getBackupsDir(addonId);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  },

  listBackups(addonId?: OverlayAddonId): MarkerBackupEntry[] {
    const ids: OverlayAddonId[] = addonId
      ? [addonId]
      : ["gw2taco", "blish-hud"];
    const entries: MarkerBackupEntry[] = [];

    for (const id of ids) {
      const dir = getBackupsDir(id);
      if (!fs.existsSync(dir)) continue;
      for (const name of fs.readdirSync(dir)) {
        if (!name.toLowerCase().endsWith(".zip")) continue;
        const entry = readBackupEntry(id, path.join(dir, name));
        if (entry) entries.push(entry);
      }
    }

    return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  createBackup(addonId: OverlayAddonId): {
    ok: boolean;
    message: string;
    backup?: MarkerBackupEntry;
  } {
    const state = configService.getAddonState(addonId);
    if (!state.installed || !state.installPath) {
      return {
        ok: false,
        message: `${addonId} is not installed or linked yet.`,
      };
    }

    const targets = getBackupTargets(addonId, state.installPath);
    if (targets.length === 0) {
      return {
        ok: false,
        message:
          addonId === "gw2taco"
            ? "No POIs/ or UI/ marker folders found in the GW2TacO directory."
            : "No markers/ or Settings/ folders found in the Blish HUD directory.",
      };
    }

    const backupDir = this.getBackupDir(addonId);
    const stamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-")
      .replace("T", "_")
      .slice(0, 19);
    const fileName = `${addonId}-markers-${stamp}.zip`;
    const zipPath = path.join(backupDir, fileName);

    try {
      const zip = new AdmZip();
      let fileCount = 0;

      for (const target of targets) {
        const files = listFilesRecursive(target.fullPath);
        for (const rel of files) {
          const abs = path.join(target.fullPath, rel);
          const zipFolder = path.posix
            .dirname(path.posix.join(target.relativeDir, rel))
            .replace(/^\.$/, "");
          zip.addLocalFile(abs, zipFolder);
          fileCount += 1;
        }
      }

      if (fileCount === 0) {
        return {
          ok: false,
          message: "Marker folders exist but contain no files to back up.",
        };
      }

      const tempPath = `${zipPath}.${process.pid}.tmp`;
      zip.writeZip(tempPath);
      fs.renameSync(tempPath, zipPath);

      const entry = readBackupEntry(addonId, zipPath);
      logService.info(
        "markers",
        `Created ${addonId} backup ${fileName} (${fileCount} files)`,
      );

      return {
        ok: true,
        message: `Backed up ${fileCount} file(s) to ${fileName}.`,
        backup: entry ?? undefined,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logService.error("markers", `Backup failed for ${addonId}: ${message}`);
      return { ok: false, message: `Backup failed: ${message}` };
    }
  },

  async restoreBackup(
    addonId: OverlayAddonId,
    fileName: string,
  ): Promise<{ ok: boolean; message: string }> {
    const state = configService.getAddonState(addonId);
    if (!state.installed || !state.installPath) {
      return {
        ok: false,
        message: `${addonId} is not installed or linked yet.`,
      };
    }

    const exe = getOverlayExecutable(addonId);
    if (await isImageRunning(exe)) {
      return {
        ok: false,
        message: `Close ${exe} before restoring a marker backup.`,
      };
    }

    try {
      const safeName = sanitizeBackupFileName(fileName);
      const backupDir = getBackupsDir(addonId);
      const zipPath = path.join(backupDir, safeName);
      if (!isPathInside(backupDir, zipPath) || !fs.existsSync(zipPath)) {
        return { ok: false, message: `Backup file not found: ${safeName}` };
      }

      const restored = extractZipSafe(zipPath, state.installPath, [], {
        stripSingleTopFolder: false,
      });
      logService.info(
        "markers",
        `Restored ${addonId} backup ${safeName} (${restored.length} files)`,
      );
      return {
        ok: true,
        message: `Restored ${restored.length} file(s) from ${safeName}.`,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logService.error("markers", `Restore failed for ${addonId}: ${message}`);
      return { ok: false, message: `Restore failed: ${message}` };
    }
  },

  deleteBackup(
    addonId: OverlayAddonId,
    fileName: string,
  ): { ok: boolean; message: string } {
    try {
      const safeName = sanitizeBackupFileName(fileName);
      const backupDir = getBackupsDir(addonId);
      const zipPath = path.join(backupDir, safeName);
      if (!isPathInside(backupDir, zipPath) || !fs.existsSync(zipPath)) {
        return { ok: false, message: `Backup file not found: ${safeName}` };
      }
      fs.unlinkSync(zipPath);
      logService.info("markers", `Deleted ${addonId} backup ${safeName}`);
      return { ok: true, message: `Deleted backup ${safeName}.` };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, message: `Delete failed: ${message}` };
    }
  },
};
