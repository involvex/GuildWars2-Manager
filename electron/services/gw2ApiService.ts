import fs from "node:fs";
import path from "node:path";
import { app, safeStorage } from "electron";
import type { Gw2ApiAccountSummary } from "../../src/shared/types";
import { logService } from "./logService";

const GW2_API_BASE = "https://api.guildwars2.com/v2";

type StoredKeyRecord = {
  encryptedBase64: string;
  cachedSummary?: Omit<Gw2ApiAccountSummary, "hasKey" | "encryptionAvailable">;
};

type StoredKeysFile = Record<string, StoredKeyRecord>;

type Gw2TokenInfoResponse = {
  permissions?: string[];
};

type Gw2AccountResponse = {
  name?: string;
  world?: number;
  created?: string;
};

function getStorePath(): string {
  return path.join(app.getPath("userData"), "gw2-api-keys.enc.json");
}

function loadStore(): StoredKeysFile {
  const filePath = getStorePath();
  if (!fs.existsSync(filePath)) return {};
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as StoredKeysFile;
    }
    return {};
  } catch {
    return {};
  }
}

function saveStore(store: StoredKeysFile): void {
  const filePath = getStorePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(store, null, 2), "utf8");
  fs.renameSync(tempPath, filePath);
}

function decryptKey(encryptedBase64: string): string | null {
  if (!safeStorage.isEncryptionAvailable()) return null;
  try {
    const buffer = Buffer.from(encryptedBase64, "base64");
    return safeStorage.decryptString(buffer);
  } catch {
    return null;
  }
}

function emptySummary(accountId: string): Gw2ApiAccountSummary {
  return {
    accountId,
    hasKey: false,
    encryptionAvailable: safeStorage.isEncryptionAvailable(),
    gw2Name: null,
    worldId: null,
    created: null,
    permissions: [],
    lastVerifiedAt: null,
    error: null,
  };
}

async function fetchGw2Summary(
  accountId: string,
  apiKey: string,
): Promise<Omit<Gw2ApiAccountSummary, "hasKey" | "encryptionAvailable">> {
  const now = new Date().toISOString();
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    Accept: "application/json",
  };

  const [tokenRes, accountRes] = await Promise.all([
    fetch(`${GW2_API_BASE}/tokeninfo`, { headers }),
    fetch(`${GW2_API_BASE}/account`, { headers }),
  ]);

  if (!tokenRes.ok) {
    throw new Error(`GW2 API /tokeninfo returned HTTP ${tokenRes.status}`);
  }
  const tokenInfo = (await tokenRes.json()) as Gw2TokenInfoResponse;
  const permissions = Array.isArray(tokenInfo.permissions)
    ? tokenInfo.permissions
    : [];

  if (!accountRes.ok) {
    return {
      accountId,
      gw2Name: null,
      worldId: null,
      created: null,
      permissions,
      lastVerifiedAt: now,
      error: `GW2 API /account returned HTTP ${accountRes.status} (ensure the key includes "account" permission).`,
    };
  }

  const account = (await accountRes.json()) as Gw2AccountResponse;
  return {
    accountId,
    gw2Name: account.name ?? null,
    worldId: typeof account.world === "number" ? account.world : null,
    created: account.created ?? null,
    permissions,
    lastVerifiedAt: now,
    error: null,
  };
}

export const gw2ApiService = {
  getStatus(accountId: string): Gw2ApiAccountSummary {
    const encryptionAvailable = safeStorage.isEncryptionAvailable();
    const record = loadStore()[accountId];
    if (!record) return emptySummary(accountId);

    const cached = record.cachedSummary;
    return {
      accountId,
      hasKey: true,
      encryptionAvailable,
      gw2Name: cached?.gw2Name ?? null,
      worldId: cached?.worldId ?? null,
      created: cached?.created ?? null,
      permissions: cached?.permissions ?? [],
      lastVerifiedAt: cached?.lastVerifiedAt ?? null,
      error: cached?.error ?? null,
    };
  },

  async setKey(
    accountId: string,
    rawApiKey: string,
  ): Promise<{
    ok: boolean;
    message: string;
    summary: Gw2ApiAccountSummary;
  }> {
    const apiKey = rawApiKey.trim();
    if (!apiKey || apiKey.length < 20) {
      return {
        ok: false,
        message: "Enter a valid Guild Wars 2 API key.",
        summary: this.getStatus(accountId),
      };
    }

    if (!safeStorage.isEncryptionAvailable()) {
      return {
        ok: false,
        message:
          "OS-backed encryption (Electron safeStorage) is unavailable on this system. Refusing to store API key in plaintext.",
        summary: this.getStatus(accountId),
      };
    }

    try {
      const summary = await fetchGw2Summary(accountId, apiKey);
      const encryptedBase64 = safeStorage
        .encryptString(apiKey)
        .toString("base64");
      const store = loadStore();
      store[accountId] = { encryptedBase64, cachedSummary: summary };
      saveStore(store);

      logService.info(
        "gw2api",
        `Saved encrypted GW2 API key for account ${accountId} (${summary.gw2Name ?? "verified"})`,
      );
      return {
        ok: true,
        message: summary.gw2Name
          ? `Connected read-only API key for ${summary.gw2Name}.`
          : "Saved encrypted API key (missing account permission for name lookup).",
        summary: {
          ...summary,
          hasKey: true,
          encryptionAvailable: true,
        },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logService.warn("gw2api", `API key validation failed: ${message}`);
      return {
        ok: false,
        message: `Failed verifying GW2 API key: ${message}`,
        summary: this.getStatus(accountId),
      };
    }
  },

  clearKey(accountId: string): { ok: boolean; message: string } {
    const store = loadStore();
    if (!(accountId in store)) {
      return { ok: true, message: "No stored API key for this account." };
    }
    delete store[accountId];
    saveStore(store);
    logService.info("gw2api", `Removed GW2 API key for account ${accountId}`);
    return { ok: true, message: "Removed encrypted GW2 API key." };
  },

  async refreshAccount(accountId: string): Promise<Gw2ApiAccountSummary> {
    const store = loadStore();
    const record = store[accountId];
    if (!record) return emptySummary(accountId);

    const apiKey = decryptKey(record.encryptedBase64);
    if (!apiKey) {
      return {
        ...this.getStatus(accountId),
        error: "Could not decrypt stored API key using safeStorage.",
      };
    }

    try {
      const summary = await fetchGw2Summary(accountId, apiKey);
      store[accountId] = { ...record, cachedSummary: summary };
      saveStore(store);
      return {
        ...summary,
        hasKey: true,
        encryptionAvailable: true,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        ...this.getStatus(accountId),
        error: message,
      };
    }
  },
};
