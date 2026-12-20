import { z } from "zod";

export const AccountProviderSchema = z.enum(["arenanet", "steam", "epic"]);
export type AccountProvider = z.infer<typeof AccountProviderSchema>;

export const LoaderModeSchema = z.enum(["standalone", "nexus"]);
export type LoaderMode = z.infer<typeof LoaderModeSchema>;

export const AddonIdSchema = z.enum([
  "nexus",
  "arcdps",
  "arcdps-bhud",
  "blish-hud",
  "gw2taco",
]);
export type AddonId = z.infer<typeof AddonIdSchema>;

export const OverlayAddonIdSchema = z.enum(["blish-hud", "gw2taco"]);
export type OverlayAddonId = z.infer<typeof OverlayAddonIdSchema>;

export const AddonCategorySchema = z.enum(["loader", "plugin", "overlay"]);
export type AddonCategory = z.infer<typeof AddonCategorySchema>;

export const DetectedFileRoleSchema = z.enum([
  "executable",
  "arcdps-or-loader",
  "chainload",
  "reshade-or-dxgi",
  "legacy-d3d9",
  "addon-dir",
  "arcdps-plugin-dir",
  "unknown",
]);
export type DetectedFileRole = z.infer<typeof DetectedFileRoleSchema>;

export const DetectedFileEntrySchema = z.object({
  relativePath: z.string(),
  fileName: z.string(),
  sizeBytes: z.number(),
  modifiedAt: z.string(),
  sha256: z.string().optional(),
  role: DetectedFileRoleSchema,
  note: z.string().optional(),
});
export type DetectedFileEntry = z.infer<typeof DetectedFileEntrySchema>;

export const ClientConfigSchema = z.object({
  installPath: z.string(),
  exeName: z.string(),
  binFolder: z.string(),
  isValid: z.boolean(),
  lastValidatedAt: z.string().nullable(),
  detectedFiles: z.array(DetectedFileEntrySchema),
});
export type ClientConfig = z.infer<typeof ClientConfigSchema>;

export const InstalledAddonStateSchema = z.object({
  id: AddonIdSchema,
  installed: z.boolean(),
  enabled: z.boolean(),
  version: z.string().nullable(),
  installPath: z.string().nullable(),
  isExternalLink: z.boolean(),
  ownedFiles: z.array(z.string()),
  checksum: z.string().nullable(),
  checksumAlgorithm: z.enum(["md5", "sha256"]).nullable().optional(),
  checksumVerified: z.boolean().optional(),
  installedAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type InstalledAddonState = z.infer<typeof InstalledAddonStateSchema>;

export const LocalDatModeSchema = z.enum([
  "isolated",
  "shared-default",
  "custom",
]);
export type LocalDatMode = z.infer<typeof LocalDatModeSchema>;

export const AccountProfileSchema = z.object({
  id: z.string(),
  label: z.string().min(1),
  provider: AccountProviderSchema,
  localDatPath: z.string().nullable(),
  localDatMode: LocalDatModeSchema,
  gfxSettingsPath: z.string().nullable(),
  launchArgs: z.array(z.string()),
  useShareArchive: z.boolean(),
  autoLaunchOverlays: z.array(OverlayAddonIdSchema),
  notes: z.string(),
  lastLaunchedAt: z.string().nullable(),
  lastNormalLaunchAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AccountProfile = z.infer<typeof AccountProfileSchema>;

export const AppPreferencesSchema = z.object({
  loaderMode: LoaderModeSchema,
  overlaysBaseDir: z.string(),
  autoCheckUpdatesOnStart: z.boolean(),
  closeOverlaysWithGame: z.boolean(),
  theme: z.literal("dark"),
});
export type AppPreferences = z.infer<typeof AppPreferencesSchema>;

export const AppConfigSchema = z.object({
  schemaVersion: z.literal(1),
  client: ClientConfigSchema,
  addons: z.record(z.string(), InstalledAddonStateSchema),
  accounts: z.array(AccountProfileSchema),
  preferences: AppPreferencesSchema,
});
export type AppConfig = z.infer<typeof AppConfigSchema>;

export type AddonSource =
  | {
      type: "github-release";
      repo: string;
      assetPattern: string;
      fallbackPattern?: string;
    }
  | {
      type: "direct";
      url: string;
      checksumUrl?: string;
      fileName: string;
    };

export type AddonManifest = {
  id: AddonId;
  name: string;
  description: string;
  category: AddonCategory;
  homepage: string;
  source: AddonSource;
  requires: AddonId[];
  conflictsWith: AddonId[];
  preservePaths: string[];
  executableName?: string;
  defaultFolderName?: string;
  notes?: string;
};

export type AddonStatusView = {
  manifest: AddonManifest;
  state: InstalledAddonState;
  latestVersion: string | null;
  updateAvailable: boolean;
  hasConflict: boolean;
  conflictReason: string | null;
  missingRequirement: AddonId | null;
  isRunning: boolean;
  downloadUrl: string | null;
  checkError: string | null;
  lastCheckedAt: string | null;
  cachedFromEtag?: boolean;
};

export type RunningProcessInfo = {
  pid: number;
  kind: "gw2" | OverlayAddonId;
  label: string;
  accountId?: string;
  startedAt: string;
  mode?: "normal" | "shareArchive";
};

export type ProgressPhase =
  | "checking"
  | "downloading"
  | "verifying"
  | "extracting"
  | "installing"
  | "complete"
  | "error";

export type ProgressEvent = {
  taskId: string;
  addonId?: AddonId;
  phase: ProgressPhase;
  percent: number;
  message: string;
};

export type LogEntry = {
  timestamp: string;
  level: "info" | "warn" | "error";
  scope: string;
  message: string;
};

export type CreateAccountInput = {
  label: string;
  provider: AccountProvider;
  localDatMode: LocalDatMode;
  localDatPath?: string | null;
  gfxSettingsPath?: string | null;
  launchArgs?: string[];
  useShareArchive?: boolean;
  autoLaunchOverlays?: OverlayAddonId[];
  notes?: string;
};

export type UpdateAccountInput = Partial<CreateAccountInput> & {
  id: string;
};

export type LaunchMode = "normal" | "shareArchive";

export type LaunchResult = {
  ok: boolean;
  message: string;
  command: string;
  args: string[];
  pid?: number;
  warnings: string[];
};

export type GraphicsProxyId = "reshade-dx11" | "dxvk";

export type GraphicsProxyStatus = {
  id: GraphicsProxyId;
  name: string;
  detected: boolean;
  enabled: boolean;
  files: string[];
  note: string;
};

export type ClientScanResult = {
  client: ClientConfig;
  warnings: string[];
  detectedOverlayPaths: Partial<Record<OverlayAddonId, string>>;
  graphicsProxies: GraphicsProxyStatus[];
};

export type MarkerBackupEntry = {
  id: string;
  addonId: OverlayAddonId;
  fileName: string;
  filePath: string;
  createdAt: string;
  sizeBytes: number;
  fileCount: number;
};

export type Gw2ApiAccountSummary = {
  accountId: string;
  hasKey: boolean;
  encryptionAvailable: boolean;
  gw2Name: string | null;
  worldId: number | null;
  created: string | null;
  permissions: string[];
  lastVerifiedAt: string | null;
  error: string | null;
};

export type MigrationResult = {
  ok: boolean;
  message: string;
  actions: string[];
  addons: AddonStatusView[];
  config: AppConfig;
};

export type MutexHelperStatus = {
  platformSupported: boolean;
  available: boolean;
  toolPath: string | null;
  recommendedDir: string;
  note: string;
};

export type FileHealthInfo = {
  exists: boolean;
  path: string | null;
  sizeBytes: number;
  modifiedAt: string | null;
};

export type AccountHealthInfo = {
  accountId: string;
  localDat: FileHealthInfo;
  gfxSettings: FileHealthInfo;
};

export type DllInspectionEntry = {
  relativePath: string;
  exists: boolean;
  sizeBytes: number;
  modifiedAt: string | null;
  sha256: string | null;
  role: DetectedFileRole;
};

export type DiagnosticsSnapshot = {
  generatedAt: string;
  platform: string;
  release: string;
  arch: string;
  versions: {
    electron: string;
    node: string;
    chrome: string;
  };
  userDataPath: string;
  configPath: string;
  clientValid: boolean;
  clientPath: string;
  loaderMode: LoaderMode;
  mutexHelper: MutexHelperStatus;
  liveProcesses: {
    gw2: boolean;
    blishHud: boolean;
    gw2Taco: boolean;
  };
  trackedProcesses: RunningProcessInfo[];
  dlls: DllInspectionEntry[];
  recentLogs: LogEntry[];
};
