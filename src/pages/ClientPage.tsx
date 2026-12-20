import { useEffect, useState } from "react";
import {
  AlertTriangle,
  FolderOpen,
  Link2,
  RefreshCw,
  Search,
  ShieldAlert,
} from "lucide-react";
import type {
  AddonId,
  ClientConfig,
  GraphicsProxyStatus,
  OverlayAddonId,
} from "../shared/types";

type ClientPageProps = {
  client: ClientConfig;
  onClientUpdated: (client: ClientConfig, warnings: string[]) => void;
  onLinkOverlay: (addonId: AddonId, folderPath: string) => Promise<void>;
  notify: (kind: "ok" | "warn" | "err", message: string) => void;
};

function formatBytes(bytes: number): string {
  if (bytes === 0) return "-";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ClientPage({
  client,
  onClientUpdated,
  onLinkOverlay,
  notify,
}: ClientPageProps) {
  const [pathInput, setPathInput] = useState(client.installPath);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<string[]>([]);
  const [overlayPaths, setOverlayPaths] = useState<
    Partial<Record<OverlayAddonId, string>>
  >({});
  const [graphicsProxies, setGraphicsProxies] = useState<GraphicsProxyStatus[]>(
    [],
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setPathInput(client.installPath);
  }, [client.installPath]);

  const handleDetect = async () => {
    setBusy(true);
    try {
      const result = await window.gw2Manager.detectClient();
      setCandidates(result.candidates);
      setOverlayPaths(result.overlayPaths);
      if (result.candidates.length === 0) {
        notify("warn", "No GW2 installations found in common locations.");
      } else {
        notify("ok", `Found ${result.candidates.length} GW2 candidate(s).`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleBrowse = async () => {
    const selected = await window.gw2Manager.selectClientFolder();
    if (!selected) return;
    setPathInput(selected);
    await handleSaveAndScan(selected);
  };

  const handleSaveAndScan = async (targetPath: string) => {
    setBusy(true);
    try {
      const result = await window.gw2Manager.setClientPath(targetPath);
      setWarnings(result.warnings);
      setOverlayPaths(result.detectedOverlayPaths);
      setGraphicsProxies(result.graphicsProxies);
      onClientUpdated(result.client, result.warnings);
      if (result.client.isValid) {
        notify("ok", `Validated GW2 client at ${result.client.installPath}`);
      } else {
        notify(
          "err",
          "Selected folder does not contain Gw2-64.exe or Gw2.exe.",
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRescan = async () => {
    setBusy(true);
    try {
      const result = await window.gw2Manager.scanClient();
      setWarnings(result.warnings);
      setOverlayPaths(result.detectedOverlayPaths);
      setGraphicsProxies(result.graphicsProxies);
      onClientUpdated(result.client, result.warnings);
      notify("ok", "Client folder rescanned.");
    } finally {
      setBusy(false);
    }
  };

  const handleBackupLegacyD3d9 = async () => {
    setBusy(true);
    try {
      const res = await window.gw2Manager.backupLegacyD3d9();
      notify(res.ok ? "ok" : "err", res.message);
      await handleRescan();
    } finally {
      setBusy(false);
    }
  };

  const handleToggleDxgi = async (nextEnabled: boolean) => {
    setBusy(true);
    try {
      const res = await window.gw2Manager.toggleDxgiProxy(nextEnabled);
      notify(res.ok ? "ok" : "err", res.message);
      await handleRescan();
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (client.isValid) {
      void window.gw2Manager.scanClient().then((res) => {
        setWarnings(res.warnings);
        setOverlayPaths(res.detectedOverlayPaths);
        setGraphicsProxies(res.graphicsProxies);
      });
    }
  }, [client.isValid]);

  const hasLegacyD3d9 = client.detectedFiles.some(
    (f) => f.role === "legacy-d3d9",
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Guild Wars 2 Client</h1>
          <p className="page-subtitle">
            Configure your installation path and inspect active DX11 proxy DLLs.
          </p>
        </div>
        <div className="header-actions">
          <button className="btn" onClick={handleDetect} disabled={busy}>
            <Search size={14} /> Auto-Detect
          </button>
          <button
            className="btn"
            onClick={handleRescan}
            disabled={busy || !client.installPath}
          >
            <RefreshCw size={14} /> Rescan
          </button>
        </div>
      </div>

      <div className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <h2 className="card-title" style={{ margin: 0 }}>
            Installation Directory
          </h2>
          {client.isValid ? (
            <span className="badge badge-ok">Valid ({client.exeName})</span>
          ) : (
            <span className="badge badge-warn">Not Configured</span>
          )}
        </div>

        <div className="input-row">
          <input
            className="input mono"
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            placeholder="e.g. C:\Program Files\Guild Wars 2"
          />
          <button className="btn" onClick={handleBrowse} disabled={busy}>
            <FolderOpen size={14} /> Browse
          </button>
          <button
            className="btn btn-primary"
            onClick={() => handleSaveAndScan(pathInput)}
            disabled={busy || !pathInput.trim()}
          >
            Save &amp; Validate
          </button>
        </div>

        {client.isValid && (
          <div className="row-gap" style={{ marginTop: 10 }}>
            <button
              className="btn btn-sm"
              onClick={() => window.gw2Manager.openPath(client.installPath)}
            >
              <FolderOpen size={12} /> Open Game Folder
            </button>
            <span className="card-desc">
              Bin folder: <span className="mono">{client.binFolder}</span>
            </span>
            {client.lastValidatedAt && (
              <span className="card-desc">
                Last scan: {new Date(client.lastValidatedAt).toLocaleString()}
              </span>
            )}
          </div>
        )}

        {candidates.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div className="card-desc" style={{ marginBottom: 6 }}>
              Detected Guild Wars 2 installs:
            </div>
            <div className="row-gap">
              {candidates.map((dir) => (
                <button
                  key={dir}
                  className="btn btn-sm"
                  onClick={() => {
                    setPathInput(dir);
                    void handleSaveAndScan(dir);
                  }}
                >
                  Use <span className="mono">{dir}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {warnings.map((warning) => (
          <div key={warning} className="alert alert-warn">
            <div className="row-gap">
              <AlertTriangle size={15} />
              <span>{warning}</span>
            </div>
          </div>
        ))}

        {hasLegacyD3d9 && (
          <div className="alert alert-err">
            <div className="row-gap">
              <ShieldAlert size={15} />
              <span>
                Legacy <span className="mono">d3d9.dll</span> found (Gw2Hook /
                d912pxy). Rename to backup so your DX11 directory stays clean.
              </span>
            </div>
            <button
              className="btn btn-sm btn-danger"
              onClick={handleBackupLegacyD3d9}
              disabled={busy}
            >
              Backup d3d9.dll
            </button>
          </div>
        )}
      </div>

      {Object.keys(overlayPaths).length > 0 && (
        <div className="card">
          <h2 className="card-title">Detected Existing Overlays</h2>
          <p className="card-desc" style={{ marginBottom: 10 }}>
            Link already-installed overlay folders to manage and launch them in
            place without overwriting your markers or settings.
          </p>
          <div className="row-gap">
            {(
              Object.entries(overlayPaths) as Array<[OverlayAddonId, string]>
            ).map(([id, dir]) => (
              <button
                key={id}
                className="btn btn-sm"
                onClick={() => void onLinkOverlay(id, dir)}
              >
                <Link2 size={13} /> Link {id}:{" "}
                <span className="mono">{dir}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {graphicsProxies.length > 0 && (
        <div className="card">
          <h2 className="card-title">Graphics Proxies (DX11 Modern)</h2>
          <p className="card-desc" style={{ marginBottom: 10 }}>
            Detection for modern DX11 replacements of legacy{" "}
            <span className="mono">Gw2Hook</span> and{" "}
            <span className="mono">d912pxy</span>.
          </p>
          <div className="grid-2">
            {graphicsProxies.map((proxy) => (
              <div
                key={proxy.id}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  padding: 12,
                }}
              >
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <strong style={{ fontSize: 13 }}>{proxy.name}</strong>
                  <span
                    className={`badge ${proxy.detected ? (proxy.enabled ? "badge-ok" : "badge-warn") : "badge-muted"}`}
                  >
                    {proxy.detected
                      ? proxy.enabled
                        ? "Active"
                        : "Paused"
                      : "Not Detected"}
                  </span>
                </div>
                <p className="card-desc" style={{ marginBottom: 6 }}>
                  {proxy.note}
                </p>
                {proxy.files.length > 0 && (
                  <div
                    className="mono"
                    style={{
                      fontSize: 11,
                      color: "var(--text-dim)",
                      marginBottom: 8,
                    }}
                  >
                    {proxy.files.join(" · ")}
                  </div>
                )}
                {proxy.id === "reshade-dx11" && proxy.detected && (
                  <button
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => void handleToggleDxgi(!proxy.enabled)}
                  >
                    {proxy.enabled ? "Disable dxgi.dll" : "Enable dxgi.dll"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <h2 className="card-title">Detected Client Files &amp; DLLs</h2>
        {client.detectedFiles.length === 0 ? (
          <p className="card-desc">
            No files scanned yet. Set a valid GW2 installation folder above.
          </p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Path</th>
                <th>Role</th>
                <th>Size</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {client.detectedFiles.map((file) => (
                <tr key={file.relativePath}>
                  <td className="mono">{file.relativePath}</td>
                  <td>
                    <RoleBadge role={file.role} />
                  </td>
                  <td className="mono">{formatBytes(file.sizeBytes)}</td>
                  <td className="card-desc">{file.note ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function RoleBadge({
  role,
}: {
  role: ClientConfig["detectedFiles"][number]["role"];
}) {
  switch (role) {
    case "executable":
      return <span className="badge badge-ok">Client Exe</span>;
    case "arcdps-or-loader":
      return <span className="badge badge-info">DX11 Proxy</span>;
    case "chainload":
      return <span className="badge badge-info">Chainload</span>;
    case "reshade-or-dxgi":
      return <span className="badge badge-muted">DXGI</span>;
    case "legacy-d3d9":
      return <span className="badge badge-err">Legacy DX9</span>;
    case "addon-dir":
    case "arcdps-plugin-dir":
      return <span className="badge badge-muted">Folder</span>;
    case "unknown":
      return <span className="badge badge-muted">Other</span>;
    default: {
      const exhaustive: never = role;
      throw new Error(`Unhandled file role: ${String(exhaustive)}`);
    }
  }
}
