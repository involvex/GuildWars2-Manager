import fs from "node:fs";
import path from "node:path";
import { app } from "electron";
import type {
  AddonId,
  AddonManifest,
  AddonStatusView,
  InstalledAddonState,
  LoaderMode,
  MigrationResult,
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

const USER_AGENT = "GuildWars2-Manager/0.2";
const MAX_DOWNLOAD_RETRIES = 2;

type ReleaseCacheEntry = {
  latestVersion: string | null;
  downloadUrl: string | null;
  checksumUrl?: string;
  etag?: string;
  cachedFromEtag?: boolean;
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
const activeDownloads = new Map<AddonId, AbortController>();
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
          "ArcDPS currently occupies d3d11.dll. Use Migrate to Nexus to move ArcDPS to addons/arcdps.dll automatically.",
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
          "An existing d3d11.dll occupies the proxy slot. Use Migrate to Nexus to chainload it as d3d11_chainload.dll or back it up manually.",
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

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchText(url: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal,
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${url}`);
  }
  return await response.text();
}

async function downloadFileWithRetry(
  url: string,
  destPath: string,
  taskId: string,
  addonId: AddonId,
  controller: AbortController,
): Promise<void> {
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= MAX_DOWNLOAD_RETRIES; attempt += 1) {
    if (controller.signal.aborted) {
      throw new Error("Download canceled.");
    }

    if (attempt > 0) {
      progressEmitter({
        taskId,
        addonId,
        phase: "downloading",
        percent: 5,
        message: `Retrying download (attempt ${attempt + 1}/${MAX_DOWNLOAD_RETRIES + 1})...`,
      });
      await sleep(750 * attempt);
    }

    try {
      await downloadFileOnce(url, destPath, taskId, addonId, controller.signal);
      return;
    } catch (error) {
      lastError = error;
      if (controller.signal.aborted) {
        throw new Error("Download canceled.", { cause: error });
      }
      logService.warn(
        "addons",
        `Download attempt ${attempt + 1} failed for ${addonId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError ?? "Download failed."));
}

async function downloadFileOnce(
  url: string,
  destPath: string,
  taskId: string,
  addonId: AddonId,
  signal: AbortSignal,
): Promise<void> {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal,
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
      /* ignore temp cleanup errors */
    }
    throw error;
  }
}

async function checkRemoteVersion(
  manifest: AddonManifest,
  signal?: AbortSignal,
): Promise<ReleaseCacheEntry> {
  const checkedAt = new Date().toISOString();
  const previous = releaseCache.get(manifest.id);

  try {
    switch (manifest.source.type) {
      case "github-release": {
        const url = `https://api.github.com/repos/${manifest.source.repo}/releases/latest`;
        const headers: Record<string, string> = {
          "User-Agent": USER_AGENT,
          Accept: "application/vnd.github+json",
        };
        if (previous?.etag) {
          headers["If-None-Match"] = previous.etag;
        }

        const response = await fetch(url, { headers, signal });
        if (response.status === 304 && previous) {
          const entry: ReleaseCacheEntry = {
            ...previous,
            cachedFromEtag: true,
            lastCheckedAt: checkedAt,
            error: null,
          };
          releaseCache.set(manifest.id, entry);
          logService.info(
            "addons",
            `Update check for ${manifest.id} served from ETag cache (304).`,
          );
          return entry;
        }

        if (!response.ok) {
          throw new Error(`HTTP ${response.status} from ${url}`);
        }

        const release = (await response.json()) as GitHubReleaseResponse;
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

        const etag = response.headers.get("etag") ?? undefined;
        const entry: ReleaseCacheEntry = {
          latestVersion: release.tag_name ?? release.name ?? null,
          downloadUrl: asset?.browser_download_url ?? null,
          etag,
          cachedFromEtag: false,
          lastCheckedAt: checkedAt,
          error: asset ? null : "No matching release asset found.",
        };
        releaseCache.set(manifest.id, entry);
        return entry;
      }
      case "direct": {
        let version: string | null = null;
        if (manifest.source.checksumUrl) {
          const md5Text = await fetchText(manifest.source.checksumUrl, signal);
          const hash = md5Text.trim().split(/\s+/)[0] ?? "";
          if (hash) {
            version = `md5:${hash.slice(0, 10)}`;
          }
        }
        const entry: ReleaseCacheEntry = {
          latestVersion: version ?? "latest",
          downloadUrl: manifest.source.url,
          checksumUrl: manifest.source.checksumUrl,
          cachedFromEtag: false,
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
      latestVersion: previous?.latestVersion ?? null,
      downloadUrl: previous?.downloadUrl ?? null,
      etag: previous?.etag,
      cachedFromEtag: false,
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
    cachedFromEtag: cached?.cachedFromEtag,
  };
}

export const addonService = {
  setProgressEmitter(emitter: (event: ProgressEvent) => void): void {
    progressEmitter = emitter;
  },

  cancelInstall(addonId: AddonId): boolean {
    const controller = activeDownloads.get(addonId);
    if (!controller) return false;
    controller.abort();
    activeDownloads.delete(addonId);
    logService.info("addons", `Canceled download for ${addonId}`);
    return true;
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

    const controller = new AbortController();
    activeDownloads.set(addonId, controller);

    try {
      progressEmitter({
        taskId,
        addonId,
        phase: "checking",
        percent: 5,
        message: `Checking latest release for ${manifest.name}...`,
      });

      const release = await checkRemoteVersion(manifest, controller.signal);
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

      await downloadFileWithRetry(
        release.downloadUrl,
        downloadPath,
        taskId,
        addonId,
        controller,
      );

      let checksum: string | null = null;
      let checksumAlgorithm: "md5" | "sha256" = "sha256";
      let checksumVerified = false;
      let installedVersion = release.latestVersion ?? "installed";

      if (manifest.source.type === "direct" && release.checksumUrl) {
        progressEmitter({
          taskId,
          addonId,
          phase: "verifying",
          percent: 90,
          message: "Verifying MD5 checksum...",
        });
        const md5Text = await fetchText(release.checksumUrl, controller.signal);
        const expectedMd5 = md5Text.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
        const actualMd5 = hashFile(downloadPath, "md5").toLowerCase();
        if (expectedMd5 && expectedMd5 !== actualMd5) {
          fs.unlinkSync(downloadPath);
          throw new Error(
            `MD5 mismatch for ${manifest.name}: expected ${expectedMd5}, got ${actualMd5}`,
          );
        }
        checksum = actualMd5;
        checksumAlgorithm = "md5";
        checksumVerified = Boolean(expectedMd5);
        installedVersion = expectedMd5
          ? `md5:${expectedMd5.slice(0, 10)}`
          : installedVersion;
      } else {
        checksum = hashFile(downloadPath, "sha256");
        checksumAlgorithm = "sha256";
        checksumVerified = true;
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
        /* ignore temp cleanup errors */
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
        checksumAlgorithm,
        checksumVerified,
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
    } finally {
      activeDownloads.delete(addonId);
    }
  },

  /**
   * Migrates a standalone GW2 DLL layout to Raidcore Nexus layout:
   * - Tracked ArcDPS at d3d11.dll -> addons/arcdps.dll
   * - Tracked arcdps-bhud at bin64/arcdps_bhud.dll -> addons/arcdps/arcdps_bhud.dll
   * - Unmanaged d3d11.dll -> d3d11_chainload.dll (with backup copy)
   * - Switches loaderMode to "nexus"
   */
  async migrateToNexus(): Promise<MigrationResult> {
    const config = configService.load();
    const { installPath, binFolder, exeName, isValid } = config.client;
    const actions: string[] = [];

    if (!isValid || !installPath) {
      return {
        ok: false,
        message: "Configure a valid GW2 installation path before migrating.",
        actions,
        addons: await this.list(),
        config,
      };
    }

    if (await isImageRunning(exeName)) {
      return {
        ok: false,
        message: "Close Guild Wars 2 before migrating to Nexus mode.",
        actions,
        addons: await this.list(),
        config,
      };
    }

    const rootD3d11 = path.join(installPath, "d3d11.dll");
    const arcdpsState = configService.getAddonState("arcdps");
    const bhudState = configService.getAddonState("arcdps-bhud");

    try {
      if (fs.existsSync(rootD3d11)) {
        const isManagedArcdps =
          arcdpsState.installed &&
          arcdpsState.ownedFiles.some(
            (f) => f.replace(/\\/g, "/").toLowerCase() === "d3d11.dll",
          );

        if (isManagedArcdps) {
          const targetArc = path.join(installPath, "addons", "arcdps.dll");
          fs.mkdirSync(path.dirname(targetArc), { recursive: true });
          const backupPath = `${rootD3d11}.pre-nexus.bak`;
          fs.copyFileSync(rootD3d11, backupPath);
          fs.renameSync(rootD3d11, targetArc);

          configService.setAddonState({
            ...arcdpsState,
            installPath,
            ownedFiles: ["addons/arcdps.dll"],
            updatedAt: new Date().toISOString(),
          });
          actions.push("Moved ArcDPS d3d11.dll -> addons/arcdps.dll");
          actions.push("Created backup d3d11.dll.pre-nexus.bak");
        } else {
          const chainloadPath = path.join(installPath, "d3d11_chainload.dll");
          if (fs.existsSync(chainloadPath)) {
            const chainBackup = `${chainloadPath}.bak-${Date.now()}`;
            fs.copyFileSync(chainloadPath, chainBackup);
            actions.push(
              `Backed up existing d3d11_chainload.dll -> ${path.basename(chainBackup)}`,
            );
          }
          fs.renameSync(rootD3d11, chainloadPath);
          actions.push(
            "Moved existing d3d11.dll -> d3d11_chainload.dll for Nexus chainloading",
          );
        }
      }

      const oldBhud = path.join(installPath, binFolder, "arcdps_bhud.dll");
      if (bhudState.installed && fs.existsSync(oldBhud)) {
        const newBhudRel = "addons/arcdps/arcdps_bhud.dll";
        const newBhud = path.join(installPath, newBhudRel);
        fs.mkdirSync(path.dirname(newBhud), { recursive: true });
        fs.renameSync(oldBhud, newBhud);
        configService.setAddonState({
          ...bhudState,
          installPath,
          ownedFiles: [newBhudRel],
          updatedAt: new Date().toISOString(),
        });
        actions.push(`Moved ${binFolder}/arcdps_bhud.dll -> ${newBhudRel}`);
      }

      const updatedConfig = configService.updatePreferences({
        loaderMode: "nexus",
      });
      actions.push("Switched Loader Mode to Raidcore Nexus");
      logService.info(
        "addons",
        `Migrated to Nexus mode: ${actions.join("; ")}`,
      );

      return {
        ok: true,
        message:
          "Migration complete. You can now install Raidcore Nexus on d3d11.dll.",
        actions,
        addons: await this.list(),
        config: updatedConfig,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logService.error("addons", `Nexus migration failed: ${message}`);
      return {
        ok: false,
        message: `Nexus migration failed: ${message}`,
        actions,
        addons: await this.list(),
        config: configService.load(),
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
      checksumAlgorithm: null,
      checksumVerified: false,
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
      checksumAlgorithm: null,
      checksumVerified: false,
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
