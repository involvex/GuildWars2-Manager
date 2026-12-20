import type {
  AccountProfile,
  AddonId,
  AddonStatusView,
  AppConfig,
  AppPreferences,
  ClientScanResult,
  CreateAccountInput,
  LaunchMode,
  LaunchResult,
  LogEntry,
  ProgressEvent,
  RunningProcessInfo,
  UpdateAccountInput,
} from "./types";

export const IPC_CHANNELS = {
  configGet: "config:get",
  configUpdatePreferences: "config:update-preferences",
  configExport: "config:export",
  configImport: "config:import",

  clientDetect: "client:detect",
  clientSelectFolder: "client:select-folder",
  clientSetPath: "client:set-path",
  clientScan: "client:scan",
  clientBackupLegacyD3d9: "client:backup-legacy-d3d9",

  addonsList: "addons:list",
  addonsCheckUpdates: "addons:check-updates",
  addonsInstall: "addons:install",
  addonsUninstall: "addons:uninstall",
  addonsSetEnabled: "addons:set-enabled",
  addonsLinkExisting: "addons:link-existing",
  addonsSelectFolder: "addons:select-folder",

  accountsList: "accounts:list",
  accountsCreate: "accounts:create",
  accountsUpdate: "accounts:update",
  accountsDelete: "accounts:delete",
  accountsImportLocalDat: "accounts:import-local-dat",
  accountsSelectFile: "accounts:select-file",
  accountsLaunch: "accounts:launch",

  launcherListRunning: "launcher:list-running",
  launcherStopProcess: "launcher:stop-process",
  launcherLaunchOverlay: "launcher:launch-overlay",

  systemOpenPath: "system:open-path",
  systemOpenExternal: "system:open-external",
  systemGetLogs: "system:get-logs",
  systemClearLogs: "system:clear-logs",

  eventProgress: "event:progress",
  eventProcessesChanged: "event:processes-changed",
} as const;

export type Gw2ManagerApi = {
  getConfig: () => Promise<AppConfig>;
  updatePreferences: (patch: Partial<AppPreferences>) => Promise<AppConfig>;
  exportConfig: () => Promise<{ ok: boolean; path?: string; message: string }>;
  importConfig: () => Promise<{
    ok: boolean;
    config?: AppConfig;
    message: string;
  }>;

  detectClient: () => Promise<{
    candidates: string[];
    overlayPaths: Partial<Record<"blish-hud" | "gw2taco", string>>;
  }>;
  selectClientFolder: () => Promise<string | null>;
  setClientPath: (installPath: string) => Promise<ClientScanResult>;
  scanClient: () => Promise<ClientScanResult>;
  backupLegacyD3d9: () => Promise<{ ok: boolean; message: string }>;

  listAddons: () => Promise<AddonStatusView[]>;
  checkAddonUpdates: (addonId?: AddonId) => Promise<AddonStatusView[]>;
  installAddon: (
    addonId: AddonId,
  ) => Promise<{ ok: boolean; message: string; addons: AddonStatusView[] }>;
  uninstallAddon: (
    addonId: AddonId,
    keepUserData: boolean,
  ) => Promise<{ ok: boolean; message: string; addons: AddonStatusView[] }>;
  setAddonEnabled: (
    addonId: AddonId,
    enabled: boolean,
  ) => Promise<{ ok: boolean; message: string; addons: AddonStatusView[] }>;
  linkExistingAddon: (
    addonId: AddonId,
    folderPath: string,
  ) => Promise<{ ok: boolean; message: string; addons: AddonStatusView[] }>;
  selectAddonFolder: (title?: string) => Promise<string | null>;

  listAccounts: () => Promise<AccountProfile[]>;
  createAccount: (input: CreateAccountInput) => Promise<AccountProfile>;
  updateAccount: (input: UpdateAccountInput) => Promise<AccountProfile>;
  deleteAccount: (id: string, deleteFiles: boolean) => Promise<void>;
  importLocalDat: (
    accountId: string,
    sourcePath: string,
  ) => Promise<AccountProfile>;
  selectFile: (filters: {
    name: string;
    extensions: string[];
  }) => Promise<string | null>;
  launchAccount: (accountId: string, mode: LaunchMode) => Promise<LaunchResult>;

  listRunning: () => Promise<RunningProcessInfo[]>;
  stopProcess: (pid: number) => Promise<{ ok: boolean; message: string }>;
  launchOverlay: (addonId: "blish-hud" | "gw2taco") => Promise<LaunchResult>;

  openPath: (targetPath: string) => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  getLogs: () => Promise<LogEntry[]>;
  clearLogs: () => Promise<void>;

  onProgress: (listener: (event: ProgressEvent) => void) => () => void;
  onProcessesChanged: (
    listener: (processes: RunningProcessInfo[]) => void,
  ) => () => void;
};
