import { contextBridge, ipcRenderer } from "electron";
import { IPC_CHANNELS, type Gw2ManagerApi } from "../src/shared/ipc";
import type { ProgressEvent, RunningProcessInfo } from "../src/shared/types";

const api: Gw2ManagerApi = {
  getConfig: () => ipcRenderer.invoke(IPC_CHANNELS.configGet),
  updatePreferences: (patch) =>
    ipcRenderer.invoke(IPC_CHANNELS.configUpdatePreferences, patch),
  exportConfig: () => ipcRenderer.invoke(IPC_CHANNELS.configExport),
  importConfig: () => ipcRenderer.invoke(IPC_CHANNELS.configImport),

  detectClient: () => ipcRenderer.invoke(IPC_CHANNELS.clientDetect),
  selectClientFolder: () => ipcRenderer.invoke(IPC_CHANNELS.clientSelectFolder),
  setClientPath: (installPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.clientSetPath, installPath),
  scanClient: () => ipcRenderer.invoke(IPC_CHANNELS.clientScan),
  backupLegacyD3d9: () =>
    ipcRenderer.invoke(IPC_CHANNELS.clientBackupLegacyD3d9),
  toggleDxgiProxy: (enabled) =>
    ipcRenderer.invoke(IPC_CHANNELS.clientToggleDxgi, enabled),

  listAddons: () => ipcRenderer.invoke(IPC_CHANNELS.addonsList),
  checkAddonUpdates: (addonId) =>
    ipcRenderer.invoke(IPC_CHANNELS.addonsCheckUpdates, addonId),
  installAddon: (addonId) =>
    ipcRenderer.invoke(IPC_CHANNELS.addonsInstall, addonId),
  cancelAddonInstall: (addonId) =>
    ipcRenderer.invoke(IPC_CHANNELS.addonsCancelInstall, addonId),
  uninstallAddon: (addonId, keepUserData) =>
    ipcRenderer.invoke(IPC_CHANNELS.addonsUninstall, addonId, keepUserData),
  setAddonEnabled: (addonId, enabled) =>
    ipcRenderer.invoke(IPC_CHANNELS.addonsSetEnabled, addonId, enabled),
  linkExistingAddon: (addonId, folderPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.addonsLinkExisting, addonId, folderPath),
  selectAddonFolder: (title) =>
    ipcRenderer.invoke(IPC_CHANNELS.addonsSelectFolder, title),
  migrateToNexus: () => ipcRenderer.invoke(IPC_CHANNELS.addonsMigrateToNexus),

  listAccounts: () => ipcRenderer.invoke(IPC_CHANNELS.accountsList),
  createAccount: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.accountsCreate, input),
  updateAccount: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.accountsUpdate, input),
  deleteAccount: (id, deleteFiles) =>
    ipcRenderer.invoke(IPC_CHANNELS.accountsDelete, id, deleteFiles),
  importLocalDat: (accountId, sourcePath) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.accountsImportLocalDat,
      accountId,
      sourcePath,
    ),
  importGfxSettings: (accountId, sourcePath) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.accountsImportGfxSettings,
      accountId,
      sourcePath,
    ),
  clearGfxSettings: (accountId) =>
    ipcRenderer.invoke(IPC_CHANNELS.accountsClearGfxSettings, accountId),
  copyLocalDatTemplate: (sourceAccountId, targetAccountId) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.accountsCopyLocalDatTemplate,
      sourceAccountId,
      targetAccountId,
    ),
  getAccountsHealth: () => ipcRenderer.invoke(IPC_CHANNELS.accountsGetHealth),
  selectFile: (filters) =>
    ipcRenderer.invoke(IPC_CHANNELS.accountsSelectFile, filters),
  launchAccount: (accountId, mode) =>
    ipcRenderer.invoke(IPC_CHANNELS.accountsLaunch, accountId, mode),

  listRunning: () => ipcRenderer.invoke(IPC_CHANNELS.launcherListRunning),
  stopProcess: (pid) =>
    ipcRenderer.invoke(IPC_CHANNELS.launcherStopProcess, pid),
  launchOverlay: (addonId) =>
    ipcRenderer.invoke(IPC_CHANNELS.launcherLaunchOverlay, addonId),
  getMutexStatus: () => ipcRenderer.invoke(IPC_CHANNELS.launcherGetMutexStatus),
  closeGw2Mutex: () => ipcRenderer.invoke(IPC_CHANNELS.launcherCloseMutex),

  getDiagnosticsSnapshot: () =>
    ipcRenderer.invoke(IPC_CHANNELS.diagnosticsSnapshot),
  exportDiagnosticsBundle: () =>
    ipcRenderer.invoke(IPC_CHANNELS.diagnosticsExportBundle),

  listMarkerBackups: (addonId) =>
    ipcRenderer.invoke(IPC_CHANNELS.markersListBackups, addonId),
  createMarkerBackup: (addonId) =>
    ipcRenderer.invoke(IPC_CHANNELS.markersCreateBackup, addonId),
  restoreMarkerBackup: (addonId, fileName) =>
    ipcRenderer.invoke(IPC_CHANNELS.markersRestoreBackup, addonId, fileName),
  deleteMarkerBackup: (addonId, fileName) =>
    ipcRenderer.invoke(IPC_CHANNELS.markersDeleteBackup, addonId, fileName),
  openMarkerBackupDir: (addonId) =>
    ipcRenderer.invoke(IPC_CHANNELS.markersOpenBackupDir, addonId),

  getGw2ApiStatus: (accountId) =>
    ipcRenderer.invoke(IPC_CHANNELS.gw2ApiGetStatus, accountId),
  setGw2ApiKey: (accountId, apiKey) =>
    ipcRenderer.invoke(IPC_CHANNELS.gw2ApiSetKey, accountId, apiKey),
  clearGw2ApiKey: (accountId) =>
    ipcRenderer.invoke(IPC_CHANNELS.gw2ApiClearKey, accountId),
  refreshGw2ApiAccount: (accountId) =>
    ipcRenderer.invoke(IPC_CHANNELS.gw2ApiRefresh, accountId),

  openPath: (targetPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.systemOpenPath, targetPath),
  openExternal: (url) =>
    ipcRenderer.invoke(IPC_CHANNELS.systemOpenExternal, url),
  getLogs: () => ipcRenderer.invoke(IPC_CHANNELS.systemGetLogs),
  clearLogs: () => ipcRenderer.invoke(IPC_CHANNELS.systemClearLogs),

  onProgress: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: ProgressEvent,
    ) => {
      listener(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.eventProgress, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.eventProgress, handler);
    };
  },

  onProcessesChanged: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: RunningProcessInfo[],
    ) => {
      listener(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.eventProcessesChanged, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.eventProcessesChanged, handler);
    };
  },
};

contextBridge.exposeInMainWorld("gw2Manager", api);
