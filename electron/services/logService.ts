import fs from "node:fs";
import path from "node:path";
import { app } from "electron";
import type { LogEntry } from "../../src/shared/types";

const MAX_MEMORY_LOGS = 400;
const logs: LogEntry[] = [];

function getLogFilePath(): string {
  return path.join(app.getPath("userData"), "logs", "manager.log");
}

function append(
  level: LogEntry["level"],
  scope: string,
  message: string,
): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    scope,
    message,
  };

  logs.push(entry);
  if (logs.length > MAX_MEMORY_LOGS) {
    logs.splice(0, logs.length - MAX_MEMORY_LOGS);
  }

  try {
    const filePath = getLogFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.appendFileSync(
      filePath,
      `[${entry.timestamp}] [${entry.level.toUpperCase()}] [${entry.scope}] ${entry.message}\n`,
      "utf8",
    );
  } catch {
    // Logging should never crash app flows.
  }
}

export const logService = {
  info(scope: string, message: string): void {
    append("info", scope, message);
  },
  warn(scope: string, message: string): void {
    append("warn", scope, message);
  },
  error(scope: string, message: string): void {
    append("error", scope, message);
  },
  getAll(): LogEntry[] {
    return [...logs].reverse();
  },
  clear(): void {
    logs.length = 0;
  },
};
