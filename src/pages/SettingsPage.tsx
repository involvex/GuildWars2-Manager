import { useEffect, useState } from "react";
import { Download, FolderOpen, RefreshCw, Trash2, Upload } from "lucide-react";
import type {
  AppConfig,
  AppPreferences,
  LoaderMode,
  LogEntry,
} from "../shared/types";

type SettingsPageProps = {
  config: AppConfig;
  onConfigChange: (config: AppConfig) => void;
  notify: (kind: "ok" | "warn" | "err", message: string) => void;
};

export function SettingsPage({
  config,
  onConfigChange,
  notify,
}: SettingsPageProps) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [overlaysDir, setOverlaysDir] = useState(
    config.preferences.overlaysBaseDir,
  );

  useEffect(() => {
    setOverlaysDir(config.preferences.overlaysBaseDir);
  }, [config.preferences.overlaysBaseDir]);

  const loadLogs = async () => {
    setLogs(await window.gw2Manager.getLogs());
  };

  useEffect(() => {
    void loadLogs();
  }, []);

  const updatePref = async (patch: Partial<AppPreferences>) => {
    const next = await window.gw2Manager.updatePreferences(patch);
    onConfigChange(next);
    notify("ok", "Preferences saved.");
  };

  const handleBrowseOverlaysDir = async () => {
    const selected = await window.gw2Manager.selectAddonFolder(
      "Select default folder for managed overlays",
    );
    if (!selected) return;
    setOverlaysDir(selected);
    await updatePref({ overlaysBaseDir: selected });
  };

  const handleExport = async () => {
    const res = await window.gw2Manager.exportConfig();
    if (res.ok) notify("ok", res.message);
  };

  const handleImport = async () => {
    const res = await window.gw2Manager.importConfig();
    if (res.ok && res.config) {
      onConfigChange(res.config);
      notify("ok", res.message);
    } else if (res.message !== "Import canceled.") {
      notify("err", res.message);
    }
  };

  const handleClearLogs = async () => {
    await window.gw2Manager.clearLogs();
    await loadLogs();
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">
            Configure addon loader behavior, overlay storage, backups, and logs.
          </p>
        </div>
      </div>

      <div className="card">
        <h2 className="card-title">Addon Loader Mode</h2>
        <p className="card-desc" style={{ marginBottom: 10 }}>
          Choose how DX11 DLL addons map into your GW2 folder. Only one DLL can
          occupy <span className="mono">d3d11.dll</span> at a time.
        </p>
        <div className="field" style={{ maxWidth: 420 }}>
          <select
            className="select"
            value={config.preferences.loaderMode}
            onChange={(e) =>
              void updatePref({ loaderMode: e.target.value as LoaderMode })
            }
          >
            <option value="standalone">
              Standalone ArcDPS (ArcDPS at d3d11.dll)
            </option>
            <option value="nexus">
              Raidcore Nexus (Nexus at d3d11.dll, ArcDPS at addons/arcdps.dll)
            </option>
          </select>
        </div>
      </div>

      <div className="card">
        <h2 className="card-title">Managed Overlays Directory</h2>
        <p className="card-desc" style={{ marginBottom: 10 }}>
          Used when installing Blish HUD or GW2TacO fresh. Externally linked
          folders stay at their original locations.
        </p>
        <div className="input-row">
          <input
            className="input mono"
            value={overlaysDir}
            onChange={(e) => setOverlaysDir(e.target.value)}
          />
          <button
            className="btn"
            onClick={() => void handleBrowseOverlaysDir()}
          >
            <FolderOpen size={14} /> Browse
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void updatePref({ overlaysBaseDir: overlaysDir })}
          >
            Save
          </button>
        </div>

        <div
          style={{
            marginTop: 14,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={config.preferences.autoCheckUpdatesOnStart}
              onChange={(e) =>
                void updatePref({ autoCheckUpdatesOnStart: e.target.checked })
              }
            />
            Check addon updates automatically when the app opens
          </label>
        </div>
      </div>

      <div className="card">
        <h2 className="card-title">Configuration Backup</h2>
        <p className="card-desc" style={{ marginBottom: 12 }}>
          Export or import your <span className="mono">config.json</span>{" "}
          (contains client path, addon metadata, and account profiles without
          passwords).
        </p>
        <div className="row-gap">
          <button className="btn" onClick={() => void handleExport()}>
            <Download size={14} /> Export Config
          </button>
          <button className="btn" onClick={() => void handleImport()}>
            <Upload size={14} /> Import Config
          </button>
        </div>
      </div>

      <div className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <h2 className="card-title" style={{ margin: 0 }}>
            Activity Logs
          </h2>
          <div className="row-gap">
            <button className="btn btn-sm" onClick={() => void loadLogs()}>
              <RefreshCw size={12} /> Refresh
            </button>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => void handleClearLogs()}
            >
              <Trash2 size={12} /> Clear
            </button>
          </div>
        </div>
        <div className="log-box">
          {logs.length === 0 ? (
            <div className="card-desc">No log entries yet.</div>
          ) : (
            logs.map((entry, idx) => (
              <div
                key={`${entry.timestamp}-${idx}`}
                className={`log-line ${
                  entry.level === "warn"
                    ? "log-warn"
                    : entry.level === "error"
                      ? "log-error"
                      : ""
                }`}
              >
                [{new Date(entry.timestamp).toLocaleTimeString()}] [
                {entry.scope}] {entry.message}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
