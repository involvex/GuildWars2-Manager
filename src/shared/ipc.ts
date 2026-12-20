import type {
  AccountHealthInfo,
  AccountProfile,
  AddonId,
  AddonStatusView,
  AppConfig,
  AppPreferences,
  ClientScanResult,
  CreateAccountInput,
  DiagnosticsSnapshot,
  Gw2ApiAccountSummary,
  LaunchMode,
  LaunchResult,
  LogEntry,
  MarkerBackupEntry,
  MigrationResult,
  MutexHelperStatus,
  OverlayAddonId,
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
  clientToggleDxgi: "client:toggle-dxgi",

  addonsList: "addons:list",
  addonsCheckUpdates: "addons:check-updates",
  addonsInstall: "addons:install",
  addonsCancelInstall: "addons:cancel-install",
  addonsUninstall: "addons:uninstall",
  addonsSetEnabled: "addons:set-enabled",
  addonsLinkExisting: "addons:link-existing",
  addonsSelectFolder: "addons:select-folder",
  addonsMigrateToNexus: "addons:migrate-to-nexus",

  accountsList: "accounts:list",
  accountsCreate: "accounts:create",
  accountsUpdate: "accounts:update",
  accountsDelete: "accounts:delete",
  accountsImportLocalDat: "accounts:import-local-dat",
  accountsImportGfxSettings: "accounts:import-gfx-settings",
  accountsClearGfxSettings: "accounts:clear-gfx-settings",
  accountsCopyLocalDatTemplate: "accounts:copy-local-dat-template",
  accountsGetHealth: "accounts:get-health",
  accountsSelectFile: "accounts:select-file",
  accountsLaunch: "accounts:launch",

  launcherListRunning: "launcher:list-running",
  launcherStopProcess: "launcher:stop-process",
  launcherLaunchOverlay: "launcher:launch-overlay",
  launcherCloseMutex: "launcher:close-mutex",
  launcherGetMutexStatus: "launcher:get-mutex-status",

  diagnosticsSnapshot: "diagnostics:snapshot",
  diagnosticsExportBundle: "diagnostics:export-bundle",

  markersListBackups: "markers:list-backups",
  markersCreateBackup: "markers:create-backup",
  markersRestoreBackup: "markers:restore-backup",
  markersDeleteBackup: "markers:delete-backup",
  markersOpenBackupDir: "markers:open-backup-dir",

  gw2ApiGetStatus: "gw2api:get-status",
  gw2ApiSetKey: "gw2api:set-key",
  gw2ApiClearKey: "gw2api:clear-key",
  gw2ApiRefresh: "gw2api:refresh",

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
  toggleDxgiProxy: (
    enabled: boolean,
  ) => Promise<{ ok: boolean; message: string }>;

  listAddons: () => Promise<AddonStatusView[]>;
  checkAddonUpdates: (addonId?: AddonId) => Promise<AddonStatusView[]>;
  installAddon: (
    addonId: AddonId,
  ) => Promise<{ ok: boolean; message: string; addons: AddonStatusView[] }>;
  cancelAddonInstall: (addonId: AddonId) => Promise<boolean>;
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
  migrateToNexus: () => Promise<MigrationResult>;

  listAccounts: () => Promise<AccountProfile[]>;
  createAccount: (input: CreateAccountInput) => Promise<AccountProfile>;
  updateAccount: (input: UpdateAccountInput) => Promise<AccountProfile>;
  deleteAccount: (id: string, deleteFiles: boolean) => Promise<void>;
  importLocalDat: (
    accountId: string,
    sourcePath: string,
  ) => Promise<AccountProfile>;
  importGfxSettings: (
    accountId: string,
    sourcePath: string,
  ) => Promise<AccountProfile>;
  clearGfxSettings: (accountId: string) => Promise<AccountProfile>;
  copyLocalDatTemplate: (
    sourceAccountId: string,
    targetAccountId: string,
  ) => Promise<{ ok: boolean; message: string }>;
  getAccountsHealth: () => Promise<AccountHealthInfo[]>;
  selectFile: (filters: {
    name: string;
    extensions: string[];
  }) => Promise<string | null>;
  launchAccount: (accountId: string, mode: LaunchMode) => Promise<LaunchResult>;

  listRunning: () => Promise<RunningProcessInfo[]>;
  stopProcess: (pid: number) => Promise<{ ok: boolean; message: string }>;
  launchOverlay: (addonId: "blish-hud" | "gw2taco") => Promise<LaunchResult>;
  getMutexStatus: () => Promise<MutexHelperStatus>;
  closeGw2Mutex: () => Promise<{
    ok: boolean;
    message: string;
    closed: number;
  }>;

  getDiagnosticsSnapshot: () => Promise<DiagnosticsSnapshot>;
  exportDiagnosticsBundle: () => Promise<{
    ok: boolean;
    path?: string;
    message: string;
  }>;

  listMarkerBackups: (addonId?: OverlayAddonId) => Promise<MarkerBackupEntry[]>;
  createMarkerBackup: (
    addonId: OverlayAddonId,
  ) => Promise<{ ok: boolean; message: string; backup?: MarkerBackupEntry }>;
  restoreMarkerBackup: (
    addonId: OverlayAddonId,
    fileName: string,
  ) => Promise<{ ok: boolean; message: string }>;
  deleteMarkerBackup: (
    addonId: OverlayAddonId,
    fileName: string,
  ) => Promise<{ ok: boolean; message: string }>;
  openMarkerBackupDir: (addonId: OverlayAddonId) => Promise<void>;

  getGw2ApiStatus: (accountId: string) => Promise<Gw2ApiAccountSummary>;
  setGw2ApiKey: (
    accountId: string,
    apiKey: string,
  ) => Promise<{
    ok: boolean;
    message: string;
    summary: Gw2ApiAccountSummary;
  }>;
  clearGw2ApiKey: (
    accountId: string,
  ) => Promise<{ ok: boolean; message: string }>;
  refreshGw2ApiAccount: (accountId: string) => Promise<Gw2ApiAccountSummary>;

  openPath: (targetPath: string) => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  getLogs: () => Promise<LogEntry[]>;
  clearLogs: () => Promise<void>;

  onProgress: (listener: (event: ProgressEvent) => void) => () => void;
  onProcessesChanged: (
    listener: (processes: RunningProcessInfo[]) => void,
  ) => () => void;
};
