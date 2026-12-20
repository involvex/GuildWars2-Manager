import fs from "node:fs";
import path from "node:path";
import { app } from "electron";
import {
  AppConfigSchema,
  type AddonId,
  type AppConfig,
  type AppPreferences,
  type InstalledAddonState,
} from "../../src/shared/types";
import { ADDON_IDS } from "./addonCatalog";
import { logService } from "./logService";

let cachedConfig: AppConfig | null = null;

function createEmptyAddonState(id: AddonId): InstalledAddonState {
  return {
    id,
    installed: false,
    enabled: false,
    version: null,
    installPath: null,
    isExternalLink: false,
    ownedFiles: [],
    checksum: null,
    installedAt: null,
    updatedAt: null,
  };
}

export function getDefaultOverlaysDir(): string {
  return path.join(app.getPath("userData"), "overlays");
}

export function getDefaultConfig(): AppConfig {
  const addons: Record<string, InstalledAddonState> = {};
  for (const id of ADDON_IDS) {
    addons[id] = createEmptyAddonState(id);
  }

  return {
    schemaVersion: 1,
    client: {
      installPath: "",
      exeName: "Gw2-64.exe",
      binFolder: "bin64",
      isValid: false,
      lastValidatedAt: null,
      detectedFiles: [],
    },
    addons,
    accounts: [],
    preferences: {
      loaderMode: "standalone",
      overlaysBaseDir: getDefaultOverlaysDir(),
      autoCheckUpdatesOnStart: false,
      closeOverlaysWithGame: false,
      theme: "dark",
    },
  };
}

function getConfigPath(): string {
  return path.join(app.getPath("userData"), "config.json");
}

function ensureAddonEntries(config: AppConfig): AppConfig {
  for (const id of ADDON_IDS) {
    if (!config.addons[id]) {
      config.addons[id] = createEmptyAddonState(id);
    }
  }
  return config;
}

function writeAtomic(filePath: string, data: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, data, "utf8");
  fs.renameSync(tempPath, filePath);
}

export const configService = {
  getPath(): string {
    return getConfigPath();
  },

  load(): AppConfig {
    if (cachedConfig) return cachedConfig;

    const configPath = getConfigPath();
    if (!fs.existsSync(configPath)) {
      cachedConfig = getDefaultConfig();
      this.save(cachedConfig);
      return cachedConfig;
    }

    try {
      const raw = fs.readFileSync(configPath, "utf8");
      const parsedJson: unknown = JSON.parse(raw);
      const parsed = AppConfigSchema.safeParse(parsedJson);
      if (parsed.success) {
        cachedConfig = ensureAddonEntries(parsed.data);
        return cachedConfig;
      }

      logService.warn(
        "config",
        `Invalid config schema; backing up and resetting: ${parsed.error.message}`,
      );
      const backupPath = `${configPath}.backup-${Date.now()}`;
      fs.copyFileSync(configPath, backupPath);
      cachedConfig = getDefaultConfig();
      this.save(cachedConfig);
      return cachedConfig;
    } catch (error) {
      logService.error(
        "config",
        `Failed reading config.json: ${error instanceof Error ? error.message : String(error)}`,
      );
      try {
        fs.copyFileSync(configPath, `${configPath}.corrupt-${Date.now()}`);
      } catch {
        // Ignore backup error.
      }
      cachedConfig = getDefaultConfig();
      this.save(cachedConfig);
      return cachedConfig;
    }
  },

  save(config: AppConfig): AppConfig {
    const normalized = ensureAddonEntries(config);
    writeAtomic(getConfigPath(), JSON.stringify(normalized, null, 2));
    cachedConfig = normalized;
    return cachedConfig;
  },

  updatePreferences(patch: Partial<AppPreferences>): AppConfig {
    const current = this.load();
    const next: AppConfig = {
      ...current,
      preferences: {
        ...current.preferences,
        ...patch,
      },
    };
    return this.save(next);
  },

  getAddonState(id: AddonId): InstalledAddonState {
    const config = this.load();
    return config.addons[id] ?? createEmptyAddonState(id);
  },

  setAddonState(state: InstalledAddonState): AppConfig {
    const current = this.load();
    return this.save({
      ...current,
      addons: {
        ...current.addons,
        [state.id]: state,
      },
    });
  },

  exportToFile(destPath: string): void {
    const current = this.load();
    writeAtomic(destPath, JSON.stringify(current, null, 2));
    logService.info("config", `Exported config to ${destPath}`);
  },

  importFromFile(sourcePath: string): AppConfig {
    const raw = fs.readFileSync(sourcePath, "utf8");
    const parsedJson: unknown = JSON.parse(raw);
    const parsed = AppConfigSchema.safeParse(parsedJson);
    if (!parsed.success) {
      throw new Error(`Invalid backup config file: ${parsed.error.message}`);
    }
    const saved = this.save(parsed.data);
    logService.info("config", `Imported config from ${sourcePath}`);
    return saved;
  },
};
