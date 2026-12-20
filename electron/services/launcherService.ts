import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import type {
  LaunchMode,
  LaunchResult,
  OverlayAddonId,
  RunningProcessInfo,
} from "../../src/shared/types";
import { buildLaunchArgs } from "../../src/shared/launchArgs";
import {
  accountService,
  getDefaultGw2GfxSettingsPath,
  getDefaultGw2LocalDatPath,
} from "./accountService";
import { getAddonManifest } from "./addonCatalog";
import { configService } from "./configService";
import { isImageRunning } from "./fsSafety";
import { logService } from "./logService";
import { mutexHelper } from "./mutexHelper";

const runningProcesses = new Map<number, RunningProcessInfo>();
let processListener: (processes: RunningProcessInfo[]) => void = () => {};

function emitProcesses(): void {
  processListener(Array.from(runningProcesses.values()));
}

function trackProcess(info: RunningProcessInfo): void {
  runningProcesses.set(info.pid, info);
  emitProcesses();
}

export const launcherService = {
  setProcessesChangedListener(
    listener: (processes: RunningProcessInfo[]) => void,
  ): void {
    processListener = listener;
  },

  listRunning(): RunningProcessInfo[] {
    return Array.from(runningProcesses.values());
  },

  async launchOverlay(addonId: OverlayAddonId): Promise<LaunchResult> {
    const manifest = getAddonManifest(addonId);
    const state = configService.getAddonState(addonId);

    if (!state.installed || !state.installPath || !manifest.executableName) {
      return {
        ok: false,
        message: `${manifest.name} is not installed or linked.`,
        command: "",
        args: [],
        warnings: [],
      };
    }

    const exePath = path.join(state.installPath, manifest.executableName);
    if (!fs.existsSync(exePath)) {
      return {
        ok: false,
        message: `Executable not found: ${exePath}`,
        command: exePath,
        args: [],
        warnings: [],
      };
    }

    const alreadyRunning = await isImageRunning(manifest.executableName);
    if (alreadyRunning) {
      return {
        ok: true,
        message: `${manifest.name} is already running.`,
        command: exePath,
        args: [],
        warnings: [],
      };
    }

    try {
      const child = spawn(exePath, [], {
        cwd: state.installPath,
        detached: true,
        stdio: "ignore",
      });
      child.unref();

      const pid = child.pid;
      if (pid) {
        trackProcess({
          pid,
          kind: addonId,
          label: manifest.name,
          startedAt: new Date().toISOString(),
        });
        child.once("exit", () => {
          runningProcesses.delete(pid);
          emitProcesses();
        });
      }

      logService.info(
        "launcher",
        `Started overlay ${manifest.name} (pid=${pid ?? "?"})`,
      );
      return {
        ok: true,
        message: `Launched ${manifest.name}.`,
        command: exePath,
        args: [],
        pid,
        warnings: [],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logService.error(
        "launcher",
        `Failed starting ${manifest.name}: ${message}`,
      );
      return {
        ok: false,
        message: `Failed launching ${manifest.name}: ${message}`,
        command: exePath,
        args: [],
        warnings: [],
      };
    }
  },

  async launchAccount(
    accountId: string,
    mode: LaunchMode,
  ): Promise<LaunchResult> {
    const config = configService.load();
    const account = accountService.getById(accountId);
    const warnings: string[] = [];

    if (!account) {
      return {
        ok: false,
        message: "Account profile not found.",
        command: "",
        args: [],
        warnings,
      };
    }

    if (!config.client.isValid || !config.client.installPath) {
      return {
        ok: false,
        message: "Configure a valid Guild Wars 2 install path first.",
        command: "",
        args: [],
        warnings,
      };
    }

    const exePath = path.join(config.client.installPath, config.client.exeName);
    if (!fs.existsSync(exePath)) {
      return {
        ok: false,
        message: `Game executable not found: ${exePath}`,
        command: exePath,
        args: [],
        warnings,
      };
    }

    const alreadyRunning = await isImageRunning(config.client.exeName);
    if (alreadyRunning && mode === "normal") {
      return {
        ok: false,
        message:
          "Guild Wars 2 is already running. Close it before starting a normal (writable) launch, or use Share Archive mode.",
        command: exePath,
        args: [],
        warnings,
      };
    }

    if (alreadyRunning && mode === "shareArchive") {
      const mutexStatus = mutexHelper.getStatus();
      if (mutexStatus.available) {
        const mutexResult = await mutexHelper.closeGw2Mutex();
        if (mutexResult.ok) {
          logService.info("launcher", mutexResult.message);
        } else {
          warnings.push(mutexResult.message);
        }
      } else {
        warnings.push(
          "Another GW2 client is running and handle64.exe is not configured. See Diagnostics to enable automatic AN-Mutex-Window-Guild Wars 2 release.",
        );
      }
    }

    // Stage per-account GFXSettings.xml profile if configured.
    if (account.gfxSettingsPath && fs.existsSync(account.gfxSettingsPath)) {
      try {
        const defaultGfx = getDefaultGw2GfxSettingsPath();
        fs.mkdirSync(path.dirname(defaultGfx), { recursive: true });
        fs.copyFileSync(account.gfxSettingsPath, defaultGfx);
        logService.info(
          "launcher",
          `Staged GFXSettings.xml for "${account.label}"`,
        );
      } catch (error) {
        warnings.push(
          `Could not stage GFXSettings.xml: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    // If an isolated or custom Local.dat is set, warn clearly on normal mode
    // so users understand how swapping works safely in v0.1.
    if (account.localDatMode !== "shared-default" && account.localDatPath) {
      const defaultDat = getDefaultGw2LocalDatPath();
      if (
        path.resolve(account.localDatPath).toLowerCase() !==
        path.resolve(defaultDat).toLowerCase()
      ) {
        if (!fs.existsSync(account.localDatPath)) {
          warnings.push(
            `Isolated Local.dat not created yet (${account.localDatPath}). Launch normally once or import an existing Local.dat.`,
          );
        } else {
          // Stage into a dedicated APPDATA symlink/copy only when safe (single client).
          if (!alreadyRunning) {
            try {
              const targetDir = path.dirname(defaultDat);
              fs.mkdirSync(targetDir, { recursive: true });
              const backupDat = `${defaultDat}.gw2m-prev`;
              if (fs.existsSync(defaultDat) && !fs.existsSync(backupDat)) {
                fs.copyFileSync(defaultDat, backupDat);
              }
              fs.copyFileSync(account.localDatPath, defaultDat);
              logService.info(
                "launcher",
                `Staged Local.dat for "${account.label}"`,
              );
            } catch (error) {
              warnings.push(
                `Could not stage Local.dat: ${error instanceof Error ? error.message : String(error)}`,
              );
            }
          } else {
            warnings.push(
              "Skipped Local.dat staging because another GW2 instance is currently running.",
            );
          }
        }
      }
    }

    const args = buildLaunchArgs(account, mode);

    try {
      const child = spawn(exePath, args, {
        cwd: config.client.installPath,
        detached: true,
        stdio: "ignore",
      });
      child.unref();

      const pid = child.pid;
      if (pid) {
        trackProcess({
          pid,
          kind: "gw2",
          label: `GW2 (${account.label})`,
          accountId: account.id,
          startedAt: new Date().toISOString(),
          mode,
        });
        child.once("exit", () => {
          runningProcesses.delete(pid);
          emitProcesses();
        });
      }

      accountService.markLaunched(account.id, mode);
      logService.info(
        "launcher",
        `Launched "${account.label}" mode=${mode} args=${JSON.stringify(args)} pid=${pid ?? "?"}`,
      );

      for (const overlayId of account.autoLaunchOverlays) {
        const overlayState = configService.getAddonState(overlayId);
        if (overlayState.installed && overlayState.enabled) {
          const overlayRes = await this.launchOverlay(overlayId);
          if (!overlayRes.ok) {
            warnings.push(overlayRes.message);
          }
        }
      }

      return {
        ok: true,
        message: `Launched Guild Wars 2 for "${account.label}" (${mode}).`,
        command: exePath,
        args,
        pid,
        warnings,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logService.error("launcher", `Launch failed: ${message}`);
      return {
        ok: false,
        message: `Failed launching Guild Wars 2: ${message}`,
        command: exePath,
        args,
        warnings,
      };
    }
  },

  stopProcess(pid: number): { ok: boolean; message: string } {
    try {
      process.kill(pid);
      runningProcesses.delete(pid);
      emitProcesses();
      logService.info("launcher", `Stopped process pid=${pid}`);
      return { ok: true, message: `Sent stop signal to PID ${pid}.` };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, message: `Could not stop PID ${pid}: ${message}` };
    }
  },
};
