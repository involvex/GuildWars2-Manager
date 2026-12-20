import { BrowserWindow, dialog, ipcMain, shell } from "electron";
import { IPC_CHANNELS } from "../../src/shared/ipc";
import type {
  AddonId,
  AppPreferences,
  CreateAccountInput,
  LaunchMode,
  OverlayAddonId,
  UpdateAccountInput,
} from "../../src/shared/types";
import { accountService } from "../services/accountService";
import { addonService } from "../services/addonService";
import { clientService } from "../services/clientService";
import { configService } from "../services/configService";
import { diagnosticsService } from "../services/diagnosticsService";
import { gw2ApiService } from "../services/gw2ApiService";
import { launcherService } from "../services/launcherService";
import { logService } from "../services/logService";
import { markerPackService } from "../services/markerPackService";
import { mutexHelper } from "../services/mutexHelper";

function openDialog(
  win: BrowserWindow | null,
  options: Electron.OpenDialogOptions,
): Promise<Electron.OpenDialogReturnValue> {
  return win
    ? dialog.showOpenDialog(win, options)
    : dialog.showOpenDialog(options);
}

function saveDialog(
  win: BrowserWindow | null,
  options: Electron.SaveDialogOptions,
): Promise<Electron.SaveDialogReturnValue> {
  return win
    ? dialog.showSaveDialog(win, options)
    : dialog.showSaveDialog(options);
}

export function registerIpcHandlers(
  getMainWindow: () => BrowserWindow | null,
): void {
  addonService.setProgressEmitter((event) => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.eventProgress, event);
    }
  });

  launcherService.setProcessesChangedListener((processes) => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.eventProcessesChanged, processes);
    }
  });

  ipcMain.handle(IPC_CHANNELS.configGet, () => configService.load());
  ipcMain.handle(
    IPC_CHANNELS.configUpdatePreferences,
    (_event, patch: Partial<AppPreferences>) =>
      configService.updatePreferences(patch),
  );
  ipcMain.handle(IPC_CHANNELS.configExport, async () => {
    const res = await saveDialog(getMainWindow(), {
      title: "Export GW2 Manager Config",
      defaultPath: "gw2-manager-config.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (res.canceled || !res.filePath) {
      return { ok: false, message: "Export canceled." };
    }
    configService.exportToFile(res.filePath);
    return {
      ok: true,
      path: res.filePath,
      message: `Exported to ${res.filePath}`,
    };
  });
  ipcMain.handle(IPC_CHANNELS.configImport, async () => {
    const res = await openDialog(getMainWindow(), {
      title: "Import GW2 Manager Config",
      properties: ["openFile"],
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (res.canceled || !res.filePaths[0]) {
      return { ok: false, message: "Import canceled." };
    }
    try {
      const config = configService.importFromFile(res.filePaths[0]);
      return { ok: true, config, message: "Configuration imported." };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle(IPC_CHANNELS.clientDetect, () =>
    clientService.detectCandidates(),
  );
  ipcMain.handle(IPC_CHANNELS.clientSelectFolder, async () => {
    const res = await openDialog(getMainWindow(), {
      title: "Select Guild Wars 2 Installation Folder",
      properties: ["openDirectory"],
    });
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });
  ipcMain.handle(IPC_CHANNELS.clientSetPath, (_event, installPath: string) =>
    clientService.scan(installPath),
  );
  ipcMain.handle(IPC_CHANNELS.clientScan, () => clientService.scan());
  ipcMain.handle(IPC_CHANNELS.clientBackupLegacyD3d9, () =>
    clientService.backupLegacyD3d9(),
  );
  ipcMain.handle(IPC_CHANNELS.clientToggleDxgi, (_event, enabled: boolean) =>
    clientService.toggleDxgiProxy(enabled),
  );

  ipcMain.handle(IPC_CHANNELS.addonsList, () => addonService.list());
  ipcMain.handle(IPC_CHANNELS.addonsCheckUpdates, (_event, addonId?: AddonId) =>
    addonService.checkUpdates(addonId),
  );
  ipcMain.handle(IPC_CHANNELS.addonsInstall, (_event, addonId: AddonId) =>
    addonService.install(addonId),
  );
  ipcMain.handle(IPC_CHANNELS.addonsCancelInstall, (_event, addonId: AddonId) =>
    addonService.cancelInstall(addonId),
  );
  ipcMain.handle(
    IPC_CHANNELS.addonsUninstall,
    (_event, addonId: AddonId, keepUserData: boolean) =>
      addonService.uninstall(addonId, keepUserData),
  );
  ipcMain.handle(
    IPC_CHANNELS.addonsSetEnabled,
    (_event, addonId: AddonId, enabled: boolean) =>
      addonService.setEnabled(addonId, enabled),
  );
  ipcMain.handle(
    IPC_CHANNELS.addonsLinkExisting,
    (_event, addonId: AddonId, folderPath: string) =>
      addonService.linkExisting(addonId, folderPath),
  );
  ipcMain.handle(
    IPC_CHANNELS.addonsSelectFolder,
    async (_event, title?: string) => {
      const res = await openDialog(getMainWindow(), {
        title: title ?? "Select Addon Folder",
        properties: ["openDirectory"],
      });
      return res.canceled ? null : (res.filePaths[0] ?? null);
    },
  );
  ipcMain.handle(IPC_CHANNELS.addonsMigrateToNexus, () =>
    addonService.migrateToNexus(),
  );

  ipcMain.handle(IPC_CHANNELS.accountsList, () => accountService.list());
  ipcMain.handle(
    IPC_CHANNELS.accountsCreate,
    (_event, input: CreateAccountInput) => accountService.create(input),
  );
  ipcMain.handle(
    IPC_CHANNELS.accountsUpdate,
    (_event, input: UpdateAccountInput) => accountService.update(input),
  );
  ipcMain.handle(
    IPC_CHANNELS.accountsDelete,
    (_event, id: string, deleteFiles: boolean) =>
      accountService.delete(id, deleteFiles),
  );
  ipcMain.handle(
    IPC_CHANNELS.accountsImportLocalDat,
    (_event, accountId: string, sourcePath: string) =>
      accountService.importLocalDat(accountId, sourcePath),
  );
  ipcMain.handle(
    IPC_CHANNELS.accountsImportGfxSettings,
    (_event, accountId: string, sourcePath: string) =>
      accountService.importGfxSettings(accountId, sourcePath),
  );
  ipcMain.handle(
    IPC_CHANNELS.accountsClearGfxSettings,
    (_event, accountId: string) => accountService.clearGfxSettings(accountId),
  );
  ipcMain.handle(
    IPC_CHANNELS.accountsCopyLocalDatTemplate,
    (_event, sourceAccountId: string, targetAccountId: string) =>
      accountService.copyLocalDatTemplate(sourceAccountId, targetAccountId),
  );
  ipcMain.handle(IPC_CHANNELS.accountsGetHealth, () =>
    accountService.getHealthAll(),
  );
  ipcMain.handle(
    IPC_CHANNELS.accountsSelectFile,
    async (_event, filters: { name: string; extensions: string[] }) => {
      const res = await openDialog(getMainWindow(), {
        title: `Select ${filters.name}`,
        properties: ["openFile"],
        filters: [filters],
      });
      return res.canceled ? null : (res.filePaths[0] ?? null);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.accountsLaunch,
    (_event, accountId: string, mode: LaunchMode) =>
      launcherService.launchAccount(accountId, mode),
  );

  ipcMain.handle(IPC_CHANNELS.launcherListRunning, () =>
    launcherService.listRunning(),
  );
  ipcMain.handle(IPC_CHANNELS.launcherStopProcess, (_event, pid: number) =>
    launcherService.stopProcess(pid),
  );
  ipcMain.handle(
    IPC_CHANNELS.launcherLaunchOverlay,
    (_event, addonId: OverlayAddonId) => launcherService.launchOverlay(addonId),
  );
  ipcMain.handle(IPC_CHANNELS.launcherGetMutexStatus, () =>
    mutexHelper.getStatus(),
  );
  ipcMain.handle(IPC_CHANNELS.launcherCloseMutex, () =>
    mutexHelper.closeGw2Mutex(),
  );

  ipcMain.handle(IPC_CHANNELS.diagnosticsSnapshot, () =>
    diagnosticsService.getSnapshot(),
  );
  ipcMain.handle(IPC_CHANNELS.diagnosticsExportBundle, async () => {
    const res = await saveDialog(getMainWindow(), {
      title: "Export Diagnostics Bundle",
      defaultPath: `gw2-manager-diagnostics-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (res.canceled || !res.filePath) {
      return { ok: false, message: "Export canceled." };
    }
    await diagnosticsService.exportBundle(res.filePath);
    return {
      ok: true,
      path: res.filePath,
      message: `Diagnostics bundle exported to ${res.filePath}`,
    };
  });

  ipcMain.handle(
    IPC_CHANNELS.markersListBackups,
    (_event, addonId?: OverlayAddonId) =>
      markerPackService.listBackups(addonId),
  );
  ipcMain.handle(
    IPC_CHANNELS.markersCreateBackup,
    (_event, addonId: OverlayAddonId) =>
      markerPackService.createBackup(addonId),
  );
  ipcMain.handle(
    IPC_CHANNELS.markersRestoreBackup,
    (_event, addonId: OverlayAddonId, fileName: string) =>
      markerPackService.restoreBackup(addonId, fileName),
  );
  ipcMain.handle(
    IPC_CHANNELS.markersDeleteBackup,
    (_event, addonId: OverlayAddonId, fileName: string) =>
      markerPackService.deleteBackup(addonId, fileName),
  );
  ipcMain.handle(
    IPC_CHANNELS.markersOpenBackupDir,
    async (_event, addonId: OverlayAddonId) => {
      await shell.openPath(markerPackService.getBackupDir(addonId));
    },
  );

  ipcMain.handle(IPC_CHANNELS.gw2ApiGetStatus, (_event, accountId: string) =>
    gw2ApiService.getStatus(accountId),
  );
  ipcMain.handle(
    IPC_CHANNELS.gw2ApiSetKey,
    (_event, accountId: string, apiKey: string) =>
      gw2ApiService.setKey(accountId, apiKey),
  );
  ipcMain.handle(IPC_CHANNELS.gw2ApiClearKey, (_event, accountId: string) =>
    gw2ApiService.clearKey(accountId),
  );
  ipcMain.handle(IPC_CHANNELS.gw2ApiRefresh, (_event, accountId: string) =>
    gw2ApiService.refreshAccount(accountId),
  );

  ipcMain.handle(
    IPC_CHANNELS.systemOpenPath,
    async (_event, targetPath: string) => {
      await shell.openPath(targetPath);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.systemOpenExternal,
    async (_event, url: string) => {
      if (url.startsWith("https://") || url.startsWith("http://")) {
        await shell.openExternal(url);
      }
    },
  );
  ipcMain.handle(IPC_CHANNELS.systemGetLogs, () => logService.getAll());
  ipcMain.handle(IPC_CHANNELS.systemClearLogs, () => logService.clear());
}
