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

export type ClientScanResult = {
  client: ClientConfig;
  warnings: string[];
  detectedOverlayPaths: Partial<Record<OverlayAddonId, string>>;
};
