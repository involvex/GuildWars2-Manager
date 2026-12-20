import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { app } from "electron";
import type { MutexHelperStatus } from "../../src/shared/types";
import { logService } from "./logService";

const execFileAsync = promisify(execFile);

export const GW2_MUTEX_NAME = "AN-Mutex-Window-Guild Wars 2";

function getToolsDir(): string {
  return path.join(app.getPath("userData"), "tools");
}

function findHandleBinary(): string | null {
  if (process.platform !== "win32") return null;

  const localCandidates = [
    path.join(getToolsDir(), "handle64.exe"),
    path.join(getToolsDir(), "handle.exe"),
  ];
  for (const candidate of localCandidates) {
    if (fs.existsSync(candidate)) return candidate;
  }

  const pathEnv = process.env["PATH"] ?? "";
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    for (const exe of ["handle64.exe", "handle.exe"]) {
      const full = path.join(dir, exe);
      if (fs.existsSync(full)) return full;
    }
  }
  return null;
}

type ParsedMutexHandle = {
  pid: number;
  handleHex: string;
};

/**
 * Parses Sysinternals handle.exe / handle64.exe output for GW2 mutex handles.
 */
export function parseHandleOutput(output: string): ParsedMutexHandle[] {
  const results: ParsedMutexHandle[] = [];
  let currentPid: number | null = null;

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const pidHeader = line.match(/pid:\s*(\d+)/i);
    if (pidHeader?.[1]) {
      currentPid = Number(pidHeader[1]);
    }

    if (
      currentPid !== null &&
      line.toLowerCase().includes(GW2_MUTEX_NAME.toLowerCase())
    ) {
      const handleMatch = line.match(/^([0-9a-f]+):\s+Mutant/i);
      if (handleMatch?.[1]) {
        results.push({ pid: currentPid, handleHex: handleMatch[1] });
      }
    }
  }

  return results;
}

export const mutexHelper = {
  getStatus(): MutexHelperStatus {
    const recommendedDir = getToolsDir();
    if (process.platform !== "win32") {
      return {
        platformSupported: false,
        available: false,
        toolPath: null,
        recommendedDir,
        note: "GW2 mutex release is only applicable on Windows.",
      };
    }

    const toolPath = findHandleBinary();
    return {
      platformSupported: true,
      available: toolPath !== null,
      toolPath,
      recommendedDir,
      note: toolPath
        ? `Ready using ${toolPath}.`
        : "Optional: place Microsoft Sysinternals handle64.exe in the tools folder (or on PATH) to close AN-Mutex-Window-Guild Wars 2 automatically for concurrent multi-account launches.",
    };
  },

  async closeGw2Mutex(): Promise<{
    ok: boolean;
    message: string;
    closed: number;
  }> {
    if (process.platform !== "win32") {
      return {
        ok: false,
        message: "Mutex release is only supported on Windows.",
        closed: 0,
      };
    }

    const binary = findHandleBinary();
    if (!binary) {
      return {
        ok: false,
        message:
          "handle64.exe not found. Place Sysinternals handle64.exe in the manager tools folder or on PATH.",
        closed: 0,
      };
    }

    try {
      const { stdout } = await execFileAsync(
        binary,
        ["-nobanner", "-accepteula", "-a", GW2_MUTEX_NAME],
        { windowsHide: true },
      );

      const handles = parseHandleOutput(stdout);
      if (handles.length === 0) {
        return {
          ok: true,
          message: "No active GW2 mutex handles found.",
          closed: 0,
        };
      }

      let closed = 0;
      for (const entry of handles) {
        await execFileAsync(
          binary,
          [
            "-nobanner",
            "-accepteula",
            "-c",
            entry.handleHex,
            "-p",
            String(entry.pid),
            "-y",
          ],
          { windowsHide: true },
        );
        closed += 1;
        logService.info(
          "mutex",
          `Closed mutex ${entry.handleHex} on PID ${entry.pid}`,
        );
      }

      return {
        ok: true,
        message: `Closed ${closed} GW2 mutex handle(s).`,
        closed,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logService.warn("mutex", `Mutex close failed: ${message}`);
      return {
        ok: false,
        message: `Failed releasing GW2 mutex (may require elevation): ${message}`,
        closed: 0,
      };
    }
  },
};
