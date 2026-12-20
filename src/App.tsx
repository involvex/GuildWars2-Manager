import { useCallback, useEffect, useState } from "react";
import {
  FolderCog,
  Layers,
  Settings,
  Square,
  Stethoscope,
  Users,
} from "lucide-react";
import type {
  AddonId,
  AddonStatusView,
  AppConfig,
  ProgressEvent,
  RunningProcessInfo,
} from "./shared/types";
import { AccountsPage } from "./pages/AccountsPage";
import { AddonsPage } from "./pages/AddonsPage";
import { ClientPage } from "./pages/ClientPage";
import { DiagnosticsPage } from "./pages/DiagnosticsPage";
import { SettingsPage } from "./pages/SettingsPage";

type TabId = "client" | "addons" | "accounts" | "diagnostics" | "settings";

type ToastState = {
  kind: "ok" | "warn" | "err";
  message: string;
} | null;

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>("client");
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [addons, setAddons] = useState<AddonStatusView[]>([]);
  const [running, setRunning] = useState<RunningProcessInfo[]>([]);
  const [progressByAddon, setProgressByAddon] = useState<
    Record<string, ProgressEvent | undefined>
  >({});
  const [toast, setToast] = useState<ToastState>(null);

  const notify = useCallback((kind: "ok" | "warn" | "err", message: string) => {
    setToast({ kind, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const reloadAll = useCallback(async () => {
    const [loadedConfig, loadedAddons, loadedRunning] = await Promise.all([
      window.gw2Manager.getConfig(),
      window.gw2Manager.listAddons(),
      window.gw2Manager.listRunning(),
    ]);
    setConfig(loadedConfig);
    setAddons(loadedAddons);
    setRunning(loadedRunning);

    if (loadedConfig.client.isValid) {
      setActiveTab("addons");
    }
    if (loadedConfig.preferences.autoCheckUpdatesOnStart) {
      const checked = await window.gw2Manager.checkAddonUpdates();
      setAddons(checked);
    }
  }, []);

  useEffect(() => {
    void reloadAll();
    const unsubProgress = window.gw2Manager.onProgress((event) => {
      if (event.addonId) {
        setProgressByAddon((prev) => ({
          ...prev,
          [event.addonId!]: event,
        }));
      }
    });
    const unsubProcesses = window.gw2Manager.onProcessesChanged((processes) => {
      setRunning(processes);
    });
    return () => {
      unsubProgress();
      unsubProcesses();
    };
  }, [reloadAll]);

  const handleLinkOverlay = async (addonId: AddonId, folderPath: string) => {
    const res = await window.gw2Manager.linkExistingAddon(addonId, folderPath);
    setAddons(res.addons);
    notify(res.ok ? "ok" : "err", res.message);
  };

  if (!config) {
    return (
      <div
        style={{
          height: "100%",
          display: "grid",
          placeItems: "center",
          color: "var(--text-muted)",
        }}
      >
        Loading Guild Wars 2 Manager...
      </div>
    );
  }

  const installedCount = addons.filter((a) => a.state.installed).length;
  const updateCount = addons.filter((a) => a.updateAvailable).length;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <img
              src="./icon.png"
              alt="GW2 Manager"
              style={{
                width: 28,
                height: 28,
                borderRadius: 6,
                display: "block",
              }}
            />
          </div>
          <div>
            <div className="brand-title">GW2 Manager</div>
            <div className="brand-sub">DX11 &amp; Multi-Account</div>
          </div>
        </div>

        <nav className="nav-list">
          <button
            className={`nav-item ${activeTab === "client" ? "active" : ""}`}
            onClick={() => setActiveTab("client")}
          >
            <FolderCog size={16} />
            <span>Client</span>
            {!config.client.isValid && <span className="nav-badge">!</span>}
          </button>

          <button
            className={`nav-item ${activeTab === "addons" ? "active" : ""}`}
            onClick={() => setActiveTab("addons")}
          >
            <Layers size={16} />
            <span>Addons</span>
            <span className="nav-badge">
              {updateCount > 0 ? `${updateCount}↑` : installedCount}
            </span>
          </button>

          <button
            className={`nav-item ${activeTab === "accounts" ? "active" : ""}`}
            onClick={() => setActiveTab("accounts")}
          >
            <Users size={16} />
            <span>Accounts</span>
            <span className="nav-badge">{config.accounts.length}</span>
          </button>

          <button
            className={`nav-item ${activeTab === "diagnostics" ? "active" : ""}`}
            onClick={() => setActiveTab("diagnostics")}
          >
            <Stethoscope size={16} />
            <span>Diagnostics</span>
          </button>

          <button
            className={`nav-item ${activeTab === "settings" ? "active" : ""}`}
            onClick={() => setActiveTab("settings")}
          >
            <Settings size={16} />
            <span>Settings</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          {running.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ color: "var(--text-muted)", fontWeight: 600 }}>
                Active Processes
              </span>
              {running.map((proc) => (
                <div key={proc.pid} className="row-between">
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {proc.label}
                  </span>
                  <button
                    className="btn btn-ghost btn-sm"
                    style={{ padding: "2px 4px" }}
                    title="Stop process"
                    onClick={async () => {
                      const res = await window.gw2Manager.stopProcess(proc.pid);
                      notify(res.ok ? "ok" : "err", res.message);
                    }}
                  >
                    <Square size={10} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <span>v0.3.0</span>
        </div>
      </aside>

      <main className="main-area">
        {activeTab === "client" && (
          <ClientPage
            client={config.client}
            onClientUpdated={(client) => {
              setConfig({ ...config, client });
              void window.gw2Manager.listAddons().then(setAddons);
            }}
            onLinkOverlay={handleLinkOverlay}
            notify={notify}
          />
        )}

        {activeTab === "addons" && (
          <AddonsPage
            addons={addons}
            loaderMode={config.preferences.loaderMode}
            progressByAddon={progressByAddon}
            onRefresh={setAddons}
            onConfigChange={setConfig}
            notify={notify}
          />
        )}

        {activeTab === "accounts" && (
          <AccountsPage
            accounts={config.accounts}
            clientValid={config.client.isValid}
            onAccountsChange={(accounts) => setConfig({ ...config, accounts })}
            notify={notify}
          />
        )}

        {activeTab === "diagnostics" && <DiagnosticsPage notify={notify} />}

        {activeTab === "settings" && (
          <SettingsPage
            config={config}
            onConfigChange={(nextConfig) => {
              setConfig(nextConfig);
              void window.gw2Manager.listAddons().then(setAddons);
            }}
            notify={notify}
          />
        )}
      </main>

      <footer className="statusbar">
        <div className="status-group">
          <span style={{ display: "inline-flex", alignItems: "center" }}>
            <span
              className={`status-dot ${config.client.isValid ? "ok" : "warn"}`}
            />
            {config.client.isValid
              ? config.client.installPath
              : "GW2 client path not set"}
          </span>
        </div>
        <div className="status-group">
          <span>
            Mode:{" "}
            {config.preferences.loaderMode === "nexus"
              ? "Nexus"
              : "Standalone ArcDPS"}
          </span>
          <span>Running: {running.length}</span>
        </div>
      </footer>

      {toast && (
        <div className={`toast ${toast.kind}`} role="status">
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
