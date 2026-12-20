import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { app } from "electron";
import type {
  AccountHealthInfo,
  AccountProfile,
  CreateAccountInput,
  FileHealthInfo,
  UpdateAccountInput,
} from "../../src/shared/types";
import { configService } from "./configService";
import { isPathInside } from "./fsSafety";
import { logService } from "./logService";

function getAccountsBaseDir(): string {
  return path.join(app.getPath("userData"), "accounts");
}

function getAccountDir(accountId: string): string {
  return path.join(getAccountsBaseDir(), accountId);
}

export function getDefaultGw2LocalDatPath(): string {
  const appData = process.env["APPDATA"] ?? app.getPath("appData");
  return path.join(appData, "Guild Wars 2", "Local.dat");
}

export function getDefaultGw2GfxSettingsPath(): string {
  const appData = process.env["APPDATA"] ?? app.getPath("appData");
  return path.join(appData, "Guild Wars 2", "GFXSettings.Gw2-64.exe.xml");
}

function getFileHealth(filePath: string | null): FileHealthInfo {
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      exists: false,
      path: filePath,
      sizeBytes: 0,
      modifiedAt: null,
    };
  }
  try {
    const stat = fs.statSync(filePath);
    return {
      exists: true,
      path: filePath,
      sizeBytes: stat.size,
      modifiedAt: stat.mtime.toISOString(),
    };
  } catch {
    return {
      exists: false,
      path: filePath,
      sizeBytes: 0,
      modifiedAt: null,
    };
  }
}

export const accountService = {
  list(): AccountProfile[] {
    return configService.load().accounts;
  },

  getById(accountId: string): AccountProfile | null {
    return (
      configService.load().accounts.find((a) => a.id === accountId) ?? null
    );
  },

  getHealthAll(): AccountHealthInfo[] {
    return this.list().map((account) => ({
      accountId: account.id,
      localDat: getFileHealth(account.localDatPath),
      gfxSettings: getFileHealth(account.gfxSettingsPath),
    }));
  },

  create(input: CreateAccountInput): AccountProfile {
    const config = configService.load();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    let localDatPath: string | null = input.localDatPath ?? null;
    if (input.localDatMode === "isolated") {
      const accountDir = getAccountDir(id);
      fs.mkdirSync(accountDir, { recursive: true });
      localDatPath = path.join(accountDir, "Local.dat");
    } else if (input.localDatMode === "shared-default") {
      localDatPath = getDefaultGw2LocalDatPath();
    }

    const profile: AccountProfile = {
      id,
      label: input.label.trim(),
      provider: input.provider,
      localDatMode: input.localDatMode,
      localDatPath,
      gfxSettingsPath: input.gfxSettingsPath ?? null,
      launchArgs: input.launchArgs ?? [],
      useShareArchive: input.useShareArchive ?? false,
      autoLaunchOverlays: input.autoLaunchOverlays ?? [],
      notes: input.notes ?? "",
      lastLaunchedAt: null,
      lastNormalLaunchAt: null,
      createdAt: now,
    };

    configService.save({
      ...config,
      accounts: [...config.accounts, profile],
    });
    logService.info(
      "accounts",
      `Created account profile "${profile.label}" (${profile.provider})`,
    );
    return profile;
  },

  update(input: UpdateAccountInput): AccountProfile {
    const config = configService.load();
    const index = config.accounts.findIndex((a) => a.id === input.id);
    if (index === -1) {
      throw new Error(`Account not found: ${input.id}`);
    }

    const existing = config.accounts[index];
    const nextMode = input.localDatMode ?? existing.localDatMode;
    let localDatPath =
      input.localDatPath !== undefined
        ? input.localDatPath
        : existing.localDatPath;

    if (nextMode === "isolated" && !localDatPath) {
      const accountDir = getAccountDir(existing.id);
      fs.mkdirSync(accountDir, { recursive: true });
      localDatPath = path.join(accountDir, "Local.dat");
    } else if (nextMode === "shared-default") {
      localDatPath = getDefaultGw2LocalDatPath();
    }

    const updated: AccountProfile = {
      ...existing,
      label: input.label !== undefined ? input.label.trim() : existing.label,
      provider: input.provider ?? existing.provider,
      localDatMode: nextMode,
      localDatPath,
      gfxSettingsPath:
        input.gfxSettingsPath !== undefined
          ? input.gfxSettingsPath
          : existing.gfxSettingsPath,
      launchArgs: input.launchArgs ?? existing.launchArgs,
      useShareArchive: input.useShareArchive ?? existing.useShareArchive,
      autoLaunchOverlays:
        input.autoLaunchOverlays ?? existing.autoLaunchOverlays,
      notes: input.notes ?? existing.notes,
    };

    const nextAccounts = [...config.accounts];
    nextAccounts[index] = updated;
    configService.save({ ...config, accounts: nextAccounts });
    logService.info("accounts", `Updated account profile "${updated.label}"`);
    return updated;
  },

  delete(accountId: string, deleteFiles: boolean): void {
    const config = configService.load();
    const target = config.accounts.find((a) => a.id === accountId);
    if (!target) return;

    if (deleteFiles && target.localDatMode === "isolated") {
      const accountDir = getAccountDir(accountId);
      if (
        isPathInside(getAccountsBaseDir(), accountDir) &&
        fs.existsSync(accountDir)
      ) {
        fs.rmSync(accountDir, { recursive: true, force: true });
      }
    }

    configService.save({
      ...config,
      accounts: config.accounts.filter((a) => a.id !== accountId),
    });
    logService.info("accounts", `Deleted account profile "${target.label}"`);
  },

  importLocalDat(accountId: string, sourcePath: string): AccountProfile {
    if (!fs.existsSync(sourcePath)) {
      throw new Error(`Source Local.dat does not exist: ${sourcePath}`);
    }
    const account = this.getById(accountId);
    if (!account) {
      throw new Error(`Account not found: ${accountId}`);
    }
    const accountDir = getAccountDir(accountId);
    fs.mkdirSync(accountDir, { recursive: true });
    const destPath = path.join(accountDir, "Local.dat");
    fs.copyFileSync(sourcePath, destPath);

    logService.info(
      "accounts",
      `Imported Local.dat for "${account.label}" from ${sourcePath}`,
    );
    return this.update({
      id: accountId,
      localDatMode: "isolated",
      localDatPath: destPath,
    });
  },

  importGfxSettings(accountId: string, sourcePath: string): AccountProfile {
    if (!fs.existsSync(sourcePath)) {
      throw new Error(`Source GFXSettings XML does not exist: ${sourcePath}`);
    }
    const account = this.getById(accountId);
    if (!account) {
      throw new Error(`Account not found: ${accountId}`);
    }
    const accountDir = getAccountDir(accountId);
    fs.mkdirSync(accountDir, { recursive: true });
    const destPath = path.join(accountDir, "GFXSettings.xml");
    fs.copyFileSync(sourcePath, destPath);

    logService.info(
      "accounts",
      `Imported GFXSettings.xml for "${account.label}" from ${sourcePath}`,
    );
    return this.update({
      id: accountId,
      gfxSettingsPath: destPath,
    });
  },

  clearGfxSettings(accountId: string): AccountProfile {
    const account = this.getById(accountId);
    if (!account) {
      throw new Error(`Account not found: ${accountId}`);
    }
    if (account.gfxSettingsPath) {
      const accountDir = getAccountDir(accountId);
      if (
        isPathInside(accountDir, account.gfxSettingsPath) &&
        fs.existsSync(account.gfxSettingsPath)
      ) {
        fs.unlinkSync(account.gfxSettingsPath);
      }
    }
    return this.update({
      id: accountId,
      gfxSettingsPath: null,
    });
  },

  copyLocalDatTemplate(
    sourceAccountId: string,
    targetAccountId: string,
  ): { ok: boolean; message: string } {
    const source = this.getById(sourceAccountId);
    const target = this.getById(targetAccountId);
    if (!source || !target) {
      return { ok: false, message: "Source or target account not found." };
    }
    if (!source.localDatPath || !fs.existsSync(source.localDatPath)) {
      return {
        ok: false,
        message: `Source account "${source.label}" does not have a Local.dat file yet.`,
      };
    }

    const destDir = getAccountDir(target.id);
    fs.mkdirSync(destDir, { recursive: true });
    const destPath = path.join(destDir, "Local.dat");
    if (fs.existsSync(destPath)) {
      fs.copyFileSync(destPath, `${destPath}.bak-${Date.now()}`);
    }
    fs.copyFileSync(source.localDatPath, destPath);
    this.update({
      id: target.id,
      localDatMode: "isolated",
      localDatPath: destPath,
    });
    logService.info(
      "accounts",
      `Copied Local.dat template from "${source.label}" to "${target.label}"`,
    );
    return {
      ok: true,
      message: `Copied Local.dat from "${source.label}" to "${target.label}". Update saved credentials on next normal launch if needed.`,
    };
  },

  markLaunched(accountId: string, mode: "normal" | "shareArchive"): void {
    const config = configService.load();
    const index = config.accounts.findIndex((a) => a.id === accountId);
    if (index === -1) return;
    const now = new Date().toISOString();
    const existing = config.accounts[index];
    const nextAccounts = [...config.accounts];
    nextAccounts[index] = {
      ...existing,
      lastLaunchedAt: now,
      lastNormalLaunchAt: mode === "normal" ? now : existing.lastNormalLaunchAt,
    };
    configService.save({ ...config, accounts: nextAccounts });
  },
};
