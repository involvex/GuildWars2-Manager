import { useCallback, useEffect, useState } from "react";
import {
  Download,
  FolderOpen,
  RefreshCw,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import type { DiagnosticsSnapshot } from "../shared/types";

type DiagnosticsPageProps = {
  notify: (kind: "ok" | "warn" | "err", message: string) => void;
};

function formatBytes(bytes: number): string {
  if (bytes === 0) return "-";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DiagnosticsPage({ notify }: DiagnosticsPageProps) {
  const [snapshot, setSnapshot] = useState<DiagnosticsSnapshot | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSnapshot = useCallback(async () => {
    setBusy(true);
    try {
      setSnapshot(await window.gw2Manager.getDiagnosticsSnapshot());
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const handleCloseMutex = async () => {
    const res = await window.gw2Manager.closeGw2Mutex();
    notify(res.ok ? "ok" : "warn", res.message);
    await loadSnapshot();
  };

  const handleExport = async () => {
    const res = await window.gw2Manager.exportDiagnosticsBundle();
    if (res.ok) notify("ok", res.message);
  };

  if (!snapshot) {
    return (
      <div className="card">
        <p className="card-desc">Collecting diagnostics...</p>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Diagnostics</h1>
          <p className="page-subtitle">
            Inspect live processes, DLL SHA-256 hashes, Windows mutex helper
            status, and export a sanitized diagnostic bundle.
          </p>
        </div>
        <div className="header-actions">
          <button
            className="btn"
            onClick={() => void loadSnapshot()}
            disabled={busy}
          >
            <RefreshCw size={14} /> Refresh
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void handleExport()}
          >
            <Download size={14} /> Export Bundle
          </button>
        </div>
      </div>

      <div className="grid-2">
        <div className="card" style={{ marginTop: 0 }}>
          <h2 className="card-title">Runtime Environment</h2>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              fontSize: 12.5,
            }}
          >
            <div>
              OS:{" "}
              <span className="mono">
                {snapshot.platform} {snapshot.release} ({snapshot.arch})
              </span>
            </div>
            <div>
              Electron / Node / Chrome:{" "}
              <span className="mono">
                {snapshot.versions.electron} / {snapshot.versions.node} /{" "}
                {snapshot.versions.chrome}
              </span>
            </div>
            <div>
              Loader mode: <span className="mono">{snapshot.loaderMode}</span>
            </div>
            <div className="row-gap" style={{ marginTop: 4 }}>
              <button
                className="btn btn-sm"
                onClick={() =>
                  void window.gw2Manager.openPath(snapshot.userDataPath)
                }
              >
                <FolderOpen size={12} /> Open App Data
              </button>
              {snapshot.clientPath && (
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    void window.gw2Manager.openPath(snapshot.clientPath)
                  }
                >
                  <FolderOpen size={12} /> Open GW2 Folder
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="card" style={{ marginTop: 0 }}>
          <div className="row-between" style={{ marginBottom: 8 }}>
            <h2 className="card-title" style={{ margin: 0 }}>
              Live Processes
            </h2>
            <ShieldCheck size={15} style={{ color: "var(--accent)" }} />
          </div>
          <div className="row-gap" style={{ marginBottom: 12 }}>
            <span
              className={`badge ${snapshot.liveProcesses.gw2 ? "badge-ok" : "badge-muted"}`}
            >
              GW2: {snapshot.liveProcesses.gw2 ? "Running" : "Stopped"}
            </span>
            <span
              className={`badge ${snapshot.liveProcesses.blishHud ? "badge-ok" : "badge-muted"}`}
            >
              Blish HUD:{" "}
              {snapshot.liveProcesses.blishHud ? "Running" : "Stopped"}
            </span>
            <span
              className={`badge ${snapshot.liveProcesses.gw2Taco ? "badge-ok" : "badge-muted"}`}
            >
              GW2TacO: {snapshot.liveProcesses.gw2Taco ? "Running" : "Stopped"}
            </span>
          </div>

          <div className="card-desc" style={{ marginBottom: 8 }}>
            Multi-client mutex helper:{" "}
            <strong
              style={{
                color: snapshot.mutexHelper.available
                  ? "var(--success)"
                  : "var(--warning)",
              }}
            >
              {snapshot.mutexHelper.available ? "Ready" : "Not Found"}
            </strong>
            <div style={{ marginTop: 4 }}>{snapshot.mutexHelper.note}</div>
          </div>
          <div className="row-gap">
            <button
              className="btn btn-sm"
              disabled={!snapshot.mutexHelper.available}
              onClick={() => void handleCloseMutex()}
            >
              <Unlock size={12} /> Release GW2 Mutex
            </button>
            <button
              className="btn btn-sm"
              onClick={() =>
                void window.gw2Manager.openPath(
                  snapshot.mutexHelper.recommendedDir,
                )
              }
            >
              <FolderOpen size={12} /> Open Tools Folder
            </button>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h2 className="card-title">DLL Hash Inspector (SHA-256)</h2>
        <table className="table">
          <thead>
            <tr>
              <th>Relative Path</th>
              <th>Status</th>
              <th>Size</th>
              <th>SHA-256</th>
            </tr>
          </thead>
          <tbody>
            {snapshot.dlls.map((dll) => (
              <tr key={dll.relativePath}>
                <td className="mono">{dll.relativePath}</td>
                <td>
                  {dll.exists ? (
                    <span
                      className={`badge ${
                        dll.role === "legacy-d3d9" ? "badge-err" : "badge-ok"
                      }`}
                    >
                      {dll.role === "legacy-d3d9" ? "Legacy DX9" : "Present"}
                    </span>
                  ) : (
                    <span className="badge badge-muted">Missing</span>
                  )}
                </td>
                <td className="mono">{formatBytes(dll.sizeBytes)}</td>
                <td
                  className="mono"
                  style={{ fontSize: 11, wordBreak: "break-all" }}
                  title={dll.sha256 ?? ""}
                >
                  {dll.sha256 ? `${dll.sha256.slice(0, 20)}...` : "-"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h2 className="card-title">Recent Log Snapshot</h2>
        <div className="log-box">
          {snapshot.recentLogs.length === 0 ? (
            <div className="card-desc">No log entries recorded yet.</div>
          ) : (
            snapshot.recentLogs.map((entry, idx) => (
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
