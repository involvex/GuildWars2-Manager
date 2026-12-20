import fs from "node:fs";
import path from "node:path";
import { app } from "electron";
import type {
  AddonId,
  AddonManifest,
  AddonStatusView,
  InstalledAddonState,
  LoaderMode,
  ProgressEvent,
} from "../../src/shared/types";
import { ADDON_CATALOG, getAddonManifest } from "./addonCatalog";
import { configService } from "./configService";
import {
  copyFileAtomic,
  extractZipSafe,
  hashFile,
  isImageRunning,
  isPathInside,
  listFilesRecursive,
  removeEmptyParents,
} from "./fsSafety";
import { logService } from "./logService";

const USER_AGENT = "GuildWars2-Manager/0.1";

type ReleaseCacheEntry = {
  latestVersion: string | null;
  downloadUrl: string | null;
  checksumUrl?: string;
  lastCheckedAt: string;
  error: string | null;
};

type GitHubReleaseAsset = {
  name?: string;
  browser_download_url?: string;
};

type GitHubReleaseResponse = {
  tag_name?: string;
  name?: string;
  assets?: GitHubReleaseAsset[];
};

const releaseCache = new Map<AddonId, ReleaseCacheEntry>();
let progressEmitter: (event: ProgressEvent) => void = () => {};

function getStagingDir(addonId: AddonId): string {
  return path.join(app.getPath("userData"), "disabled-addons", addonId);
}

function getTempDownloadDir(): string {
  return path.join(app.getPath("temp"), "gw2-manager-downloads");
}

function resolveTargetRelativePath(
  addonId: AddonId,
  loaderMode: LoaderMode,
): { baseDir: string; relativeFiles: string[] } | null {
  const config = configService.load();
  const gameDir = config.client.installPath;

  switch (addonId) {
    case "nexus":
      if (!gameDir) return null;
      return { baseDir: gameDir, relativeFiles: ["d3d11.dll"] };
    case "arcdps":
      if (!gameDir) return null;
      return {
        baseDir: gameDir,
        relativeFiles:
          loaderMode === "nexus" ? ["addons/arcdps.dll"] : ["d3d11.dll"],
      };
    case "arcdps-bhud":
      if (!gameDir) return null;
      return {
        baseDir: gameDir,
        relativeFiles:
          loaderMode === "nexus"
            ? ["addons/arcdps/arcdps_bhud.dll"]
            : [path.posix.join(config.client.binFolder, "arcdps_bhud.dll")],
      };
    case "blish-hud":
    case "gw2taco": {
      const state = configService.getAddonState(addonId);
      const manifest = getAddonManifest(addonId);
      const folderName = manifest.defaultFolderName ?? addonId;
      const baseDir =
        state.installPath ??
        path.join(config.preferences.overlaysBaseDir, folderName);
      return { baseDir, relativeFiles: state.ownedFiles };
    }
    default: {
      const exhaustive: never = addonId;
      throw new Error(`Unhandled addon id: ${String(exhaustive)}`);
    }
  }
}

function evaluateConflict(
  manifest: AddonManifest,
  state: InstalledAddonState,
  loaderMode: LoaderMode,
): { hasConflict: boolean; reason: string | null } {
  const config = configService.load();
  const gameDir = config.client.installPath;
  const nexusState = configService.getAddonState("nexus");
  const arcdpsState = configService.getAddonState("arcdps");

  if (manifest.id === "nexus" && loaderMode === "standalone") {
    if (arcdpsState.installed && arcdpsState.enabled) {
      return {
        hasConflict: true,
        reason:
          "ArcDPS currently occupies d3d11.dll. Switch Loader Mode to Nexus in Settings before installing Nexus.",
      };
    }
  }

  if (
    manifest.id === "arcdps" &&
    loaderMode === "standalone" &&
    nexusState.installed &&
    nexusState.enabled
  ) {
    return {
      hasConflict: true,
      reason:
        "Raidcore Nexus is enabled on d3d11.dll. Switch Loader Mode to Nexus so ArcDPS installs to addons/arcdps.dll.",
    };
  }

  if (
    !state.installed &&
    gameDir &&
    config.client.isValid &&
    ((manifest.id === "arcdps" && loaderMode === "standalone") ||
      manifest.id === "nexus")
  ) {
    const existingD3d11 = path.join(gameDir, "d3d11.dll");
    if (fs.existsSync(existingD3d11)) {
      return {
        hasConflict: true,
        reason:
          "An unmanaged d3d11.dll already exists in your GW2 directory. Back it up or switch loader mode before installing.",
      };
    }
  }

  return { hasConflict: false, reason: null };
}

function getMissingRequirement(manifest: AddonManifest): AddonId | null {
  for (const reqId of manifest.requires) {
    const reqState = configService.getAddonState(reqId);
    if (!reqState.installed || !reqState.enabled) {
      return reqId;
    }
  }
  return null;
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/vnd.github+json",
    },
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${url}`);
  }
  return (await response.json()) as T;
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${url}`);
  }
  return await response.text();
}

async function downloadFileWithProgress(
  url: string,
  destPath: string,
  taskId: string,
  addonId: AddonId,
): Promise<void> {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
  });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed (${response.status}): ${url}`);
  }

  const totalBytes = Number(response.headers.get("content-length") ?? 0);
  const reader = response.body.getReader();
  const tempPath = `${destPath}.${process.pid}.part`;
  const stream = fs.createWriteStream(tempPath);

  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      stream.write(value);
      const percent =
        totalBytes > 0
          ? Math.min(99, Math.round((received / totalBytes) * 100))
          : 50;
      progressEmitter({
        taskId,
        addonId,
        phase: "downloading",
        percent,
        message:
          totalBytes > 0
            ? `Downloading (${Math.round(received / 1024)} KB / ${Math.round(totalBytes / 1024)} KB)`
            : `Downloading (${Math.round(received / 1024)} KB)`,
      });
    }
    await new Promise<void>((resolve, reject) => {
      stream.end(() => resolve());
      stream.on("error", reject);
    });
    fs.renameSync(tempPath, destPath);
  } catch (error) {
    stream.destroy();
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // Ignore cleanup error.
    }
    throw error;
  }
}

async function checkRemoteVersion(
  manifest: AddonManifest,
): Promise<ReleaseCacheEntry> {
  const checkedAt = new Date().toISOString();
  try {
    switch (manifest.source.type) {
      case "github-release": {
        const url = `https://api.github.com/repos/${manifest.source.repo}/releases/latest`;
        const release = await fetchJson<GitHubReleaseResponse>(url);
        const assets = release.assets ?? [];
        const primaryRegex = new RegExp(manifest.source.assetPattern, "i");
        const fallbackRegex = manifest.source.fallbackPattern
          ? new RegExp(manifest.source.fallbackPattern, "i")
          : null;
        const asset =
          assets.find((a) => a.name && primaryRegex.test(a.name)) ??
          (fallbackRegex
            ? assets.find((a) => a.name && fallbackRegex.test(a.name))
            : undefined);

        const entry: ReleaseCacheEntry = {
          latestVersion: release.tag_name ?? release.name ?? null,
          downloadUrl: asset?.browser_download_url ?? null,
          lastCheckedAt: checkedAt,
          error: asset ? null : "No matching release asset found.",
        };
        releaseCache.set(manifest.id, entry);
        return entry;
      }
      case "direct": {
        let version: string | null = null;
        if (manifest.source.checksumUrl) {
          const md5Text = await fetchText(manifest.source.checksumUrl);
          const hash = md5Text.trim().split(/\s+/)[0] ?? "";
          if (hash) {
            version = `md5:${hash.slice(0, 10)}`;
          }
        }
        const entry: ReleaseCacheEntry = {
          latestVersion: version ?? "latest",
          downloadUrl: manifest.source.url,
          checksumUrl: manifest.source.checksumUrl,
          lastCheckedAt: checkedAt,
          error: null,
        };
        releaseCache.set(manifest.id, entry);
        return entry;
      }
      default: {
        const exhaustive: never = manifest.source;
        throw new Error(`Unhandled addon source: ${String(exhaustive)}`);
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logService.warn(
      "addons",
      `Failed checking updates for ${manifest.id}: ${message}`,
    );
    const entry: ReleaseCacheEntry = {
      latestVersion: null,
      downloadUrl: null,
      lastCheckedAt: checkedAt,
      error: message,
    };
    releaseCache.set(manifest.id, entry);
    return entry;
  }
}

async function isAddonExecutableRunning(addonId: AddonId): Promise<boolean> {
  const manifest = getAddonManifest(addonId);
  if (manifest.category === "overlay" && manifest.executableName) {
    return await isImageRunning(manifest.executableName);
  }
  const config = configService.load();
  return await isImageRunning(config.client.exeName);
}

function buildStatusView(
  manifest: AddonManifest,
  runningMap: Record<AddonId, boolean>,
): AddonStatusView {
  const config = configService.load();
  const state = configService.getAddonState(manifest.id);
  const cached = releaseCache.get(manifest.id);
  const conflict = evaluateConflict(
    manifest,
    state,
    config.preferences.loaderMode,
  );
  const missingRequirement = getMissingRequirement(manifest);

  const latestVersion = cached?.latestVersion ?? null;
  let updateAvailable = false;
  if (state.installed && latestVersion && state.version) {
    updateAvailable = latestVersion !== state.version;
  } else if (state.installed && latestVersion && !state.version) {
    updateAvailable = true;
  }

  return {
    manifest,
    state,
    latestVersion,
    updateAvailable,
    hasConflict: conflict.hasConflict,
    conflictReason: conflict.reason,
    missingRequirement,
    isRunning: runningMap[manifest.id] ?? false,
    downloadUrl: cached?.downloadUrl ?? null,
    checkError: cached?.error ?? null,
    lastCheckedAt: cached?.lastCheckedAt ?? null,
  };
}

export const addonService = {
  setProgressEmitter(emitter: (event: ProgressEvent) => void): void {
    progressEmitter = emitter;
  },

  async list(): Promise<AddonStatusView[]> {
    const runningMap = await this.getRunningMap();
    return ADDON_CATALOG.map((manifest) =>
      buildStatusView(manifest, runningMap),
    );
  },

  async getRunningMap(): Promise<Record<AddonId, boolean>> {
    const config = configService.load();
    const [gw2Running, blishRunning, tacoRunning] = await Promise.all([
      isImageRunning(config.client.exeName),
      isImageRunning("Blish HUD.exe"),
      isImageRunning("GW2TacO.exe"),
    ]);
    return {
      nexus: gw2Running,
      arcdps: gw2Running,
      "arcdps-bhud": gw2Running,
      "blish-hud": blishRunning,
      gw2taco: tacoRunning,
    };
  },

  async checkUpdates(addonId?: AddonId): Promise<AddonStatusView[]> {
    const targets = addonId ? [getAddonManifest(addonId)] : ADDON_CATALOG;
    await Promise.all(targets.map((manifest) => checkRemoteVersion(manifest)));
    return await this.list();
  },

  async install(
    addonId: AddonId,
  ): Promise<{ ok: boolean; message: string; addons: AddonStatusView[] }> {
    const manifest = getAddonManifest(addonId);
    const config = configService.load();
    const taskId = `install-${addonId}-${Date.now()}`;

    if (manifest.category !== "overlay" && !config.client.isValid) {
      return {
        ok: false,
        message:
          "Configure a valid Guild Wars 2 install path before installing game addons.",
        addons: await this.list(),
      };
    }

    const currentState = configService.getAddonState(addonId);
    const conflict = evaluateConflict(
      manifest,
      currentState,
      config.preferences.loaderMode,
    );
    if (conflict.hasConflict && conflict.reason) {
      return {
        ok: false,
        message: conflict.reason,
        addons: await this.list(),
      };
    }

    if (await isAddonExecutableRunning(addonId)) {
      return {
        ok: false,
        message:
          manifest.category === "overlay"
            ? `Close ${manifest.name} before installing or updating it.`
            : "Close Guild Wars 2 before installing or updating game DLL addons.",
        addons: await this.list(),
      };
    }

    try {
      progressEmitter({
        taskId,
        addonId,
        phase: "checking",
        percent: 5,
        message: `Checking latest release for ${manifest.name}...`,
      });

      const release = await checkRemoteVersion(manifest);
      if (!release.downloadUrl) {
        throw new Error(
          release.error ?? "No downloadable release asset found.",
        );
      }

      const urlObj = new URL(release.downloadUrl);
      const rawName = path.basename(urlObj.pathname) || `${addonId}.bin`;
      const downloadPath = path.join(
        getTempDownloadDir(),
        `${addonId}-${rawName}`,
      );

      await downloadFileWithProgress(
        release.downloadUrl,
        downloadPath,
        taskId,
        addonId,
      );

      let checksum: string | null = null;
      let installedVersion = release.latestVersion ?? "installed";

      if (manifest.source.type === "direct" && release.checksumUrl) {
        progressEmitter({
          taskId,
          addonId,
          phase: "verifying",
          percent: 90,
          message: "Verifying MD5 checksum...",
        });
        const md5Text = await fetchText(release.checksumUrl);
        const expectedMd5 = md5Text.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
        const actualMd5 = hashFile(downloadPath, "md5").toLowerCase();
        if (expectedMd5 && expectedMd5 !== actualMd5) {
          fs.unlinkSync(downloadPath);
          throw new Error(
            `MD5 mismatch for ${manifest.name}: expected ${expectedMd5}, got ${actualMd5}`,
          );
        }
        checksum = actualMd5;
        installedVersion = expectedMd5
          ? `md5:${expectedMd5.slice(0, 10)}`
          : installedVersion;
      } else {
        checksum = hashFile(downloadPath, "sha256");
      }

      progressEmitter({
        taskId,
        addonId,
        phase: "installing",
        percent: 94,
        message: `Installing ${manifest.name}...`,
      });

      const now = new Date().toISOString();
      const isZip = downloadPath.toLowerCase().endsWith(".zip");
      let installPath: string;
      let ownedFiles: string[] = [];

      if (manifest.category === "overlay") {
        const folderName = manifest.defaultFolderName ?? manifest.id;
        installPath =
          currentState.installPath ??
          path.join(config.preferences.overlaysBaseDir, folderName);
        if (!isZip) {
          throw new Error(`Expected a zip release for ${manifest.name}.`);
        }
        progressEmitter({
          taskId,
          addonId,
          phase: "extracting",
          percent: 95,
          message: `Extracting ${manifest.name} (preserving user data)...`,
        });
        ownedFiles = extractZipSafe(
          downloadPath,
          installPath,
          manifest.preservePaths,
        );
      } else {
        const target = resolveTargetRelativePath(
          addonId,
          config.preferences.loaderMode,
        );
        if (!target) {
          throw new Error("Could not resolve installation target directory.");
        }
        installPath = target.baseDir;
        const targetRel = target.relativeFiles[0];
        if (!targetRel) {
          throw new Error("No target file path defined for addon.");
        }
        const targetFull = path.join(installPath, targetRel);

        if (isZip) {
          const tempExtractDir = path.join(
            getTempDownloadDir(),
            `${addonId}-extract-${Date.now()}`,
          );
          const extracted = extractZipSafe(downloadPath, tempExtractDir, []);
          const dllFile =
            extracted.find((f) => f.toLowerCase().endsWith(".dll")) ?? null;
          if (!dllFile) {
            fs.rmSync(tempExtractDir, { recursive: true, force: true });
            throw new Error(`No DLL found inside ${manifest.name} archive.`);
          }
          copyFileAtomic(path.join(tempExtractDir, dllFile), targetFull);
          fs.rmSync(tempExtractDir, { recursive: true, force: true });
        } else {
          copyFileAtomic(downloadPath, targetFull);
        }
        ownedFiles = [targetRel];
      }

      try {
        fs.unlinkSync(downloadPath);
      } catch {
        // Ignore temp file cleanup error.
      }

      const nextState: InstalledAddonState = {
        id: addonId,
        installed: true,
        enabled: true,
        version: installedVersion,
        installPath,
        isExternalLink: currentState.isExternalLink,
        ownedFiles: Array.from(
          new Set([...currentState.ownedFiles, ...ownedFiles]),
        ),
        checksum,
        installedAt: currentState.installedAt ?? now,
        updatedAt: now,
      };
      configService.setAddonState(nextState);
      logService.info(
        "addons",
        `Installed ${manifest.name} (${installedVersion}) to ${installPath}`,
      );

      progressEmitter({
        taskId,
        addonId,
        phase: "complete",
        percent: 100,
        message: `${manifest.name} (${installedVersion}) installed.`,
      });

      return {
        ok: true,
        message: `${manifest.name} (${installedVersion}) installed successfully.`,
        addons: await this.list(),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logService.error("addons", `Install failed for ${addonId}: ${message}`);
      progressEmitter({
        taskId,
        addonId,
        phase: "error",
        percent: 0,
        message,
      });
      return {
        ok: false,
        message: `Failed to install ${manifest.name}: ${message}`,
        addons: await this.list(),
      };
    }
  },

  async setEnabled(
    addonId: AddonId,
    enabled: boolean,
  ): Promise<{ ok: boolean; message: string; addons: AddonStatusView[] }> {
    const manifest = getAddonManifest(addonId);
    const state = configService.getAddonState(addonId);

    if (!state.installed) {
      return {
        ok: false,
        message: `${manifest.name} is not installed.`,
        addons: await this.list(),
      };
    }

    if (manifest.category === "overlay") {
      configService.setAddonState({ ...state, enabled });
      return {
        ok: true,
        message: `${manifest.name} ${enabled ? "enabled" : "disabled"} for auto-launch.`,
        addons: await this.list(),
      };
    }

    if (await isAddonExecutableRunning(addonId)) {
      return {
        ok: false,
        message: "Close Guild Wars 2 before enabling or disabling DLL addons.",
        addons: await this.list(),
      };
    }

    const baseDir = state.installPath;
    if (!baseDir) {
      return {
        ok: false,
        message: `${manifest.name} has no recorded install path.`,
        addons: await this.list(),
      };
    }

    const stagingDir = getStagingDir(addonId);
    try {
      if (!enabled && state.enabled) {
        fs.mkdirSync(stagingDir, { recursive: true });
        for (const rel of state.ownedFiles) {
          const src = path.join(baseDir, rel);
          const dst = path.join(stagingDir, rel);
          if (fs.existsSync(src)) {
            fs.mkdirSync(path.dirname(dst), { recursive: true });
            fs.renameSync(src, dst);
            removeEmptyParents(path.dirname(src), baseDir);
          }
        }
        configService.setAddonState({ ...state, enabled: false });
        logService.info("addons", `Disabled ${manifest.name}`);
      } else if (enabled && !state.enabled) {
        for (const rel of state.ownedFiles) {
          const src = path.join(stagingDir, rel);
          const dst = path.join(baseDir, rel);
          if (fs.existsSync(src)) {
            fs.mkdirSync(path.dirname(dst), { recursive: true });
            fs.renameSync(src, dst);
          }
        }
        configService.setAddonState({ ...state, enabled: true });
        logService.info("addons", `Enabled ${manifest.name}`);
      }

      return {
        ok: true,
        message: `${manifest.name} ${enabled ? "enabled" : "disabled"}.`,
        addons: await this.list(),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logService.error(
        "addons",
        `Failed toggling ${manifest.name}: ${message}`,
      );
      return {
        ok: false,
        message: `Failed updating ${manifest.name}: ${message}`,
        addons: await this.list(),
      };
    }
  },

  async uninstall(
    addonId: AddonId,
    keepUserData: boolean,
  ): Promise<{ ok: boolean; message: string; addons: AddonStatusView[] }> {
    const manifest = getAddonManifest(addonId);
    const state = configService.getAddonState(addonId);

    if (!state.installed) {
      return {
        ok: false,
        message: `${manifest.name} is not installed.`,
        addons: await this.list(),
      };
    }

    if (await isAddonExecutableRunning(addonId)) {
      return {
        ok: false,
        message:
          manifest.category === "overlay"
            ? `Close ${manifest.name} before uninstalling.`
            : "Close Guild Wars 2 before uninstalling game DLL addons.",
        addons: await this.list(),
      };
    }

    const stagingDir = getStagingDir(addonId);

    if (state.isExternalLink && keepUserData) {
      configService.setAddonState({
        ...state,
        installed: false,
        enabled: false,
        isExternalLink: false,
        installPath: null,
        ownedFiles: [],
      });
      logService.info("addons", `Unlinked external ${manifest.name}`);
      return {
        ok: true,
        message: `${manifest.name} unlinked (files left untouched on disk).`,
        addons: await this.list(),
      };
    }

    const baseDir = state.installPath;
    if (baseDir) {
      for (const rel of state.ownedFiles) {
        const target = path.join(baseDir, rel);
        if (!isPathInside(baseDir, target)) continue;
        if (fs.existsSync(target)) {
          fs.rmSync(target, { force: true });
          removeEmptyParents(path.dirname(target), baseDir);
        }
      }

      if (
        !keepUserData &&
        manifest.category === "overlay" &&
        !state.isExternalLink &&
        fs.existsSync(baseDir)
      ) {
        const overlaysRoot = configService.load().preferences.overlaysBaseDir;
        if (isPathInside(overlaysRoot, baseDir)) {
          fs.rmSync(baseDir, { recursive: true, force: true });
        }
      }
    }

    if (fs.existsSync(stagingDir)) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    }

    configService.setAddonState({
      id: addonId,
      installed: false,
      enabled: false,
      version: null,
      installPath: null,
      isExternalLink: false,
      ownedFiles: [],
      checksum: null,
      installedAt: null,
      updatedAt: null,
    });
    logService.info("addons", `Uninstalled ${manifest.name}`);

    return {
      ok: true,
      message: `${manifest.name} uninstalled.`,
      addons: await this.list(),
    };
  },

  async linkExisting(
    addonId: AddonId,
    folderPath: string,
  ): Promise<{ ok: boolean; message: string; addons: AddonStatusView[] }> {
    const manifest = getAddonManifest(addonId);
    if (manifest.category !== "overlay" || !manifest.executableName) {
      return {
        ok: false,
        message:
          "Only external overlays (Blish HUD, GW2TacO) can be linked as existing folders.",
        addons: await this.list(),
      };
    }

    const exePath = path.join(folderPath, manifest.executableName);
    if (!fs.existsSync(exePath)) {
      return {
        ok: false,
        message: `Could not find ${manifest.executableName} inside ${folderPath}.`,
        addons: await this.list(),
      };
    }

    const now = new Date().toISOString();
    const files = listFilesRecursive(folderPath);
    configService.setAddonState({
      id: addonId,
      installed: true,
      enabled: true,
      version: "external",
      installPath: folderPath,
      isExternalLink: true,
      ownedFiles: files,
      checksum: null,
      installedAt: now,
      updatedAt: now,
    });
    logService.info(
      "addons",
      `Linked existing ${manifest.name} at ${folderPath}`,
    );

    return {
      ok: true,
      message: `Linked existing ${manifest.name} from ${folderPath}.`,
      addons: await this.list(),
    };
  },
};
