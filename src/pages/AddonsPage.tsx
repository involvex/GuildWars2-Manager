import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Link2,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import type {
  AddonId,
  AddonStatusView,
  AppConfig,
  LoaderMode,
  MarkerBackupEntry,
  OverlayAddonId,
  ProgressEvent,
} from "../shared/types";

type AddonsPageProps = {
  addons: AddonStatusView[];
  loaderMode: LoaderMode;
  progressByAddon: Record<string, ProgressEvent | undefined>;
  onRefresh: (addons: AddonStatusView[]) => void;
  onConfigChange: (config: AppConfig) => void;
  notify: (kind: "ok" | "warn" | "err", message: string) => void;
};

export function AddonsPage({
  addons,
  loaderMode,
  progressByAddon,
  onRefresh,
  onConfigChange,
  notify,
}: AddonsPageProps) {
  const [checking, setChecking] = useState(false);
  const [busyId, setBusyId] = useState<AddonId | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [markerBackups, setMarkerBackups] = useState<MarkerBackupEntry[]>([]);
  const [backupBusy, setBackupBusy] = useState<string | null>(null);

  const refreshBackups = async () => {
    setMarkerBackups(await window.gw2Manager.listMarkerBackups());
  };

  useEffect(() => {
    void refreshBackups();
  }, []);

  const handleCreateBackup = async (addonId: OverlayAddonId) => {
    setBackupBusy(`create:${addonId}`);
    try {
      const res = await window.gw2Manager.createMarkerBackup(addonId);
      notify(res.ok ? "ok" : "err", res.message);
      await refreshBackups();
    } finally {
      setBackupBusy(null);
    }
  };

  const handleRestoreBackup = async (entry: MarkerBackupEntry) => {
    const confirmed = window.confirm(
      `Restore marker backup "${entry.fileName}" into ${entry.addonId}? Existing files with matching paths will be overwritten.`,
    );
    if (!confirmed) return;
    setBackupBusy(`restore:${entry.id}`);
    try {
      const res = await window.gw2Manager.restoreMarkerBackup(
        entry.addonId,
        entry.fileName,
      );
      notify(res.ok ? "ok" : "err", res.message);
    } finally {
      setBackupBusy(null);
    }
  };

  const handleDeleteBackup = async (entry: MarkerBackupEntry) => {
    const res = await window.gw2Manager.deleteMarkerBackup(
      entry.addonId,
      entry.fileName,
    );
    notify(res.ok ? "ok" : "err", res.message);
    await refreshBackups();
  };

  const handleCheckAll = async () => {
    setChecking(true);
    try {
      const updated = await window.gw2Manager.checkAddonUpdates();
      onRefresh(updated);
      notify("ok", "Checked latest releases for all managed addons.");
    } catch (error) {
      notify(
        "err",
        error instanceof Error ? error.message : "Failed checking updates.",
      );
    } finally {
      setChecking(false);
    }
  };

  const handleInstall = async (addonId: AddonId) => {
    setBusyId(addonId);
    try {
      const res = await window.gw2Manager.installAddon(addonId);
      onRefresh(res.addons);
      notify(res.ok ? "ok" : "err", res.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggle = async (addonId: AddonId, nextEnabled: boolean) => {
    setBusyId(addonId);
    try {
      const res = await window.gw2Manager.setAddonEnabled(addonId, nextEnabled);
      onRefresh(res.addons);
      notify(res.ok ? "ok" : "err", res.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleUninstall = async (item: AddonStatusView) => {
    const keepUserData = item.manifest.category === "overlay";
    const confirmed = window.confirm(
      item.state.isExternalLink
        ? `Unlink ${item.manifest.name} from the manager? Files on disk will remain intact.`
        : keepUserData
          ? `Uninstall ${item.manifest.name}? User data/POIs will be preserved when possible.`
          : `Uninstall ${item.manifest.name}?`,
    );
    if (!confirmed) return;

    setBusyId(item.manifest.id);
    try {
      const res = await window.gw2Manager.uninstallAddon(
        item.manifest.id,
        keepUserData,
      );
      onRefresh(res.addons);
      notify(res.ok ? "ok" : "err", res.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleLinkExisting = async (item: AddonStatusView) => {
    const selected = await window.gw2Manager.selectAddonFolder(
      `Select existing ${item.manifest.name} folder`,
    );
    if (!selected) return;
    setBusyId(item.manifest.id);
    try {
      const res = await window.gw2Manager.linkExistingAddon(
        item.manifest.id,
        selected,
      );
      onRefresh(res.addons);
      notify(res.ok ? "ok" : "err", res.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleLaunchOverlay = async (addonId: "blish-hud" | "gw2taco") => {
    const res = await window.gw2Manager.launchOverlay(addonId);
    notify(res.ok ? "ok" : "err", res.message);
  };

  const handleCancelInstall = async (addonId: AddonId) => {
    const canceled = await window.gw2Manager.cancelAddonInstall(addonId);
    if (canceled) {
      notify("warn", `Canceling download for ${addonId}...`);
    }
  };

  const handleMigrateToNexus = async () => {
    const confirmed = window.confirm(
      "Migrate your GW2 DLL layout to Raidcore Nexus mode? Standalone ArcDPS (d3d11.dll) will move to addons/arcdps.dll (with backup), or any other d3d11.dll will move to d3d11_chainload.dll.",
    );
    if (!confirmed) return;
    setMigrating(true);
    try {
      const res = await window.gw2Manager.migrateToNexus();
      onRefresh(res.addons);
      onConfigChange(res.config);
      notify(res.ok ? "ok" : "err", res.message);
    } finally {
      setMigrating(false);
    }
  };

  const loaders = addons.filter((a) => a.manifest.category === "loader");
  const plugins = addons.filter((a) => a.manifest.category === "plugin");
  const overlays = addons.filter((a) => a.manifest.category === "overlay");

  const renderGroup = (title: string, items: AddonStatusView[]) => (
    <div>
      <div className="section-label">{title}</div>
      <div className="grid-2">
        {items.map((item) => {
          const progress = progressByAddon[item.manifest.id];
          const isBusy = busyId === item.manifest.id;
          const isOverlay = item.manifest.category === "overlay";
          const showProgress =
            progress &&
            progress.phase !== "complete" &&
            progress.phase !== "error";

          return (
            <div
              key={item.manifest.id}
              className="card"
              style={{ marginTop: 0 }}
            >
              <div className="row-between" style={{ marginBottom: 6 }}>
                <h3 className="card-title" style={{ margin: 0 }}>
                  {item.manifest.name}
                </h3>
                <div className="row-gap" style={{ gap: 5 }}>
                  {item.isRunning && (
                    <span className="badge badge-info">Running</span>
                  )}
                  {item.state.isExternalLink && (
                    <span className="badge badge-muted">Linked</span>
                  )}
                  {item.state.installed ? (
                    item.state.enabled ? (
                      <span className="badge badge-ok">Enabled</span>
                    ) : (
                      <span className="badge badge-warn">Disabled</span>
                    )
                  ) : (
                    <span className="badge badge-muted">Not Installed</span>
                  )}
                  {item.updateAvailable && (
                    <span className="badge badge-warn">Update</span>
                  )}
                  {item.state.checksumVerified &&
                    item.state.checksumAlgorithm && (
                      <span
                        className="badge badge-ok"
                        title={item.state.checksum ?? undefined}
                      >
                        <CheckCircle2 size={10} />{" "}
                        {item.state.checksumAlgorithm.toUpperCase()}
                      </span>
                    )}
                </div>
              </div>

              <p className="card-desc">{item.manifest.description}</p>

              <div
                className="row-gap"
                style={{
                  marginTop: 10,
                  fontSize: 12,
                  color: "var(--text-muted)",
                }}
              >
                <span>
                  Installed:{" "}
                  <span className="mono">{item.state.version ?? "-"}</span>
                </span>
                <span>
                  Latest:{" "}
                  <span className="mono">{item.latestVersion ?? "-"}</span>
                </span>
                {item.cachedFromEtag && (
                  <span className="badge badge-muted">ETag 304</span>
                )}
              </div>

              {item.state.installPath && (
                <div
                  className="mono"
                  style={{
                    marginTop: 6,
                    fontSize: 11,
                    color: "var(--text-dim)",
                    wordBreak: "break-all",
                  }}
                >
                  {item.state.installPath}
                </div>
              )}

              {item.manifest.notes && (
                <p
                  className="card-desc"
                  style={{
                    marginTop: 8,
                    fontSize: 11.5,
                    color: "var(--text-dim)",
                  }}
                >
                  {item.manifest.notes}
                </p>
              )}

              {item.hasConflict && item.conflictReason && (
                <div className="alert alert-warn">
                  <div className="row-gap">
                    <AlertTriangle size={14} />
                    <span>{item.conflictReason}</span>
                  </div>
                </div>
              )}

              {item.missingRequirement && (
                <div className="alert alert-info">
                  Requires <strong>{item.missingRequirement}</strong> installed
                  and enabled.
                </div>
              )}

              {item.checkError && (
                <div className="alert alert-err">
                  Update check failed: {item.checkError}
                </div>
              )}

              {showProgress && (
                <div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${progress.percent}%` }}
                    />
                  </div>
                  <div className="row-between" style={{ marginTop: 4 }}>
                    <div className="card-desc" style={{ fontSize: 11 }}>
                      {progress.message}
                    </div>
                    <button
                      className="btn btn-ghost btn-sm"
                      style={{ padding: "2px 6px", fontSize: 11 }}
                      onClick={() => void handleCancelInstall(item.manifest.id)}
                    >
                      <X size={11} /> Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="row-gap" style={{ marginTop: 12 }}>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleInstall(item.manifest.id)}
                  disabled={isBusy || item.hasConflict || item.isRunning}
                >
                  <Download size={13} />
                  {item.state.installed
                    ? item.updateAvailable
                      ? "Update"
                      : "Reinstall"
                    : "Install"}
                </button>

                {item.state.installed && (
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      void handleToggle(item.manifest.id, !item.state.enabled)
                    }
                    disabled={isBusy || (item.isRunning && !isOverlay)}
                  >
                    <Power size={13} />
                    {item.state.enabled ? "Disable" : "Enable"}
                  </button>
                )}

                {isOverlay && item.state.installed && (
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      void handleLaunchOverlay(
                        item.manifest.id as "blish-hud" | "gw2taco",
                      )
                    }
                  >
                    <Play size={13} /> Launch
                  </button>
                )}

                {isOverlay && (
                  <button
                    className="btn btn-sm"
                    onClick={() => void handleLinkExisting(item)}
                    disabled={isBusy}
                  >
                    <Link2 size={13} /> Link Folder
                  </button>
                )}

                {item.state.installPath && (
                  <button
                    className="btn btn-ghost btn-sm"
                    title="Open folder"
                    onClick={() =>
                      void window.gw2Manager.openPath(item.state.installPath!)
                    }
                  >
                    <FolderOpen size={13} />
                  </button>
                )}

                <button
                  className="btn btn-ghost btn-sm"
                  title="Open project page"
                  onClick={() =>
                    void window.gw2Manager.openExternal(item.manifest.homepage)
                  }
                >
                  <ExternalLink size={13} />
                </button>

                {item.state.installed && (
                  <button
                    className="btn btn-danger btn-sm"
                    style={{ marginLeft: "auto" }}
                    onClick={() => void handleUninstall(item)}
                    disabled={isBusy || item.isRunning}
                  >
                    <Trash2 size={13} />
                    {item.state.isExternalLink ? "Unlink" : "Remove"}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Addons &amp; Overlays</h1>
          <p className="page-subtitle">
            Loader mode:{" "}
            <strong style={{ color: "var(--accent)" }}>
              {loaderMode === "nexus"
                ? "Raidcore Nexus (addons/arcdps.dll)"
                : "Standalone ArcDPS (d3d11.dll)"}
            </strong>
            . Change this in Settings.
          </p>
        </div>
        <div className="header-actions">
          {loaderMode === "standalone" && (
            <button
              className="btn"
              onClick={() => void handleMigrateToNexus()}
              disabled={migrating}
            >
              <ArrowRightLeft size={14} />
              {migrating ? "Migrating..." : "Migrate to Nexus"}
            </button>
          )}
          <button
            className="btn"
            onClick={() => void handleCheckAll()}
            disabled={checking}
          >
            <RefreshCw size={14} />
            {checking ? "Checking..." : "Check Updates"}
          </button>
        </div>
      </div>

      {renderGroup("DX11 Addon Loader", loaders)}
      {renderGroup("Combat & Integration Plugins", plugins)}
      {renderGroup("External Overlays", overlays)}

      <div className="card" style={{ marginTop: 18 }}>
        <div className="row-between" style={{ marginBottom: 8 }}>
          <div>
            <h2 className="card-title" style={{ margin: 0 }}>
              Marker Pack &amp; Overlay Data Backups
            </h2>
            <p className="card-desc" style={{ marginTop: 4 }}>
              Safe zip backups of <span className="mono">POIs/</span> &amp;{" "}
              <span className="mono">UI/</span> (GW2TacO) or{" "}
              <span className="mono">markers/</span> &amp;{" "}
              <span className="mono">Settings/</span> (Blish HUD).
            </p>
          </div>
          <div className="row-gap">
            {(["gw2taco", "blish-hud"] as const).map((ovId) => {
              const ovInstalled = overlays.some(
                (a) => a.manifest.id === ovId && a.state.installed,
              );
              return (
                <button
                  key={ovId}
                  className="btn btn-sm"
                  disabled={!ovInstalled || backupBusy !== null}
                  onClick={() => void handleCreateBackup(ovId)}
                >
                  <Archive size={13} /> Backup{" "}
                  {ovId === "gw2taco" ? "GW2TacO" : "Blish HUD"}
                </button>
              );
            })}
          </div>
        </div>

        {markerBackups.length === 0 ? (
          <p className="card-desc">No marker pack backups saved yet.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Overlay</th>
                <th>Backup File</th>
                <th>Files</th>
                <th>Size</th>
                <th>Created</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {markerBackups.map((b) => (
                <tr key={b.id}>
                  <td>
                    <span className="badge badge-info">{b.addonId}</span>
                  </td>
                  <td className="mono">{b.fileName}</td>
                  <td>{b.fileCount}</td>
                  <td className="mono">
                    {b.sizeBytes >= 1024 * 1024
                      ? `${(b.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
                      : `${Math.round(b.sizeBytes / 1024)} KB`}
                  </td>
                  <td className="card-desc">
                    {new Date(b.createdAt).toLocaleString()}
                  </td>
                  <td>
                    <div className="row-gap" style={{ justifyContent: "end" }}>
                      <button
                        className="btn btn-sm"
                        disabled={backupBusy !== null}
                        onClick={() => void handleRestoreBackup(b)}
                      >
                        <RotateCcw size={12} /> Restore
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        title="Open backup folder"
                        onClick={() =>
                          void window.gw2Manager.openMarkerBackupDir(b.addonId)
                        }
                      >
                        <FolderOpen size={12} />
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        disabled={backupBusy !== null}
                        onClick={() => void handleDeleteBackup(b)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <div className="card-title">Intentionally Excluded / Legacy</div>
        <p className="card-desc">
          <span className="mono">megai2/d912pxy</span> (archived DX9 proxy),{" "}
          <span className="mono">Krappa322/arcdps_healing_stats</span>{" "}
          (skipped), and <span className="mono">Gw2Hook</span> (DX9-only{" "}
          <span className="mono">d3d9.dll</span>) are not auto-installed. Use
          the Client page to back up any stray{" "}
          <span className="mono">d3d9.dll</span>.
        </p>
      </div>
    </div>
  );
}
