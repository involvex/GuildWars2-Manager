import { useEffect, useMemo, useState } from "react";
import {
  Copy,
  Edit3,
  FileUp,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Trash2,
  X,
} from "lucide-react";
import { COMMON_LAUNCH_FLAGS, buildLaunchArgs } from "../shared/launchArgs";
import type {
  AccountHealthInfo,
  AccountProfile,
  AccountProvider,
  CreateAccountInput,
  Gw2ApiAccountSummary,
  LaunchMode,
  LocalDatMode,
  OverlayAddonId,
} from "../shared/types";

type AccountsPageProps = {
  accounts: AccountProfile[];
  clientValid: boolean;
  onAccountsChange: (accounts: AccountProfile[]) => void;
  notify: (kind: "ok" | "warn" | "err", message: string) => void;
};

type FormState = {
  id: string | null;
  label: string;
  provider: AccountProvider;
  localDatMode: LocalDatMode;
  localDatPath: string;
  launchArgs: string[];
  useShareArchive: boolean;
  autoLaunchOverlays: OverlayAddonId[];
  notes: string;
};

const EMPTY_FORM: FormState = {
  id: null,
  label: "",
  provider: "arenanet",
  localDatMode: "isolated",
  localDatPath: "",
  launchArgs: ["-maploadinfo"],
  useShareArchive: false,
  autoLaunchOverlays: [],
  notes: "",
};

export function AccountsPage({
  accounts,
  clientValid,
  onAccountsChange,
  notify,
}: AccountsPageProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [customArg, setCustomArg] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [healthById, setHealthById] = useState<
    Record<string, AccountHealthInfo | undefined>
  >({});
  const [apiById, setApiById] = useState<
    Record<string, Gw2ApiAccountSummary | undefined>
  >({});
  const [apiModalAccount, setApiModalAccount] = useState<AccountProfile | null>(
    null,
  );
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [apiBusy, setApiBusy] = useState(false);

  const refreshHealth = async () => {
    const entries = await window.gw2Manager.getAccountsHealth();
    const next: Record<string, AccountHealthInfo> = {};
    for (const item of entries) {
      next[item.accountId] = item;
    }
    setHealthById(next);
  };

  const refreshApiSummaries = async (list: AccountProfile[]) => {
    const results = await Promise.all(
      list.map((acc) => window.gw2Manager.getGw2ApiStatus(acc.id)),
    );
    const next: Record<string, Gw2ApiAccountSummary> = {};
    for (const item of results) {
      next[item.accountId] = item;
    }
    setApiById(next);
  };

  useEffect(() => {
    void refreshHealth();
    void refreshApiSummaries(accounts);
  }, [accounts]);

  const handleSaveApiKey = async () => {
    if (!apiModalAccount) return;
    setApiBusy(true);
    try {
      const res = await window.gw2Manager.setGw2ApiKey(
        apiModalAccount.id,
        apiKeyInput,
      );
      setApiById((prev) => ({ ...prev, [apiModalAccount.id]: res.summary }));
      notify(res.ok ? "ok" : "err", res.message);
      if (res.ok) {
        setApiKeyInput("");
        setApiModalAccount(null);
      }
    } finally {
      setApiBusy(false);
    }
  };

  const handleRefreshApiKey = async (accountId: string) => {
    setApiBusy(true);
    try {
      const summary = await window.gw2Manager.refreshGw2ApiAccount(accountId);
      setApiById((prev) => ({ ...prev, [accountId]: summary }));
      if (summary.error) {
        notify("warn", summary.error);
      } else {
        notify(
          "ok",
          summary.gw2Name
            ? `Verified ${summary.gw2Name} via GW2 API.`
            : "GW2 API token refreshed.",
        );
      }
    } finally {
      setApiBusy(false);
    }
  };

  const handleClearApiKey = async (accountId: string) => {
    setApiBusy(true);
    try {
      const res = await window.gw2Manager.clearGw2ApiKey(accountId);
      const summary = await window.gw2Manager.getGw2ApiStatus(accountId);
      setApiById((prev) => ({ ...prev, [accountId]: summary }));
      notify(res.ok ? "ok" : "err", res.message);
      setApiModalAccount(null);
    } finally {
      setApiBusy(false);
    }
  };

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setCustomArg("");
    setModalOpen(true);
  };

  const openEdit = (account: AccountProfile) => {
    setForm({
      id: account.id,
      label: account.label,
      provider: account.provider,
      localDatMode: account.localDatMode,
      localDatPath: account.localDatPath ?? "",
      launchArgs: [...account.launchArgs],
      useShareArchive: account.useShareArchive,
      autoLaunchOverlays: [...account.autoLaunchOverlays],
      notes: account.notes,
    });
    setCustomArg("");
    setModalOpen(true);
  };

  const previewArgs = useMemo(() => {
    const fakeProfile: AccountProfile = {
      id: form.id ?? "preview",
      label: form.label || "Account",
      provider: form.provider,
      localDatMode: form.localDatMode,
      localDatPath: form.localDatPath || null,
      gfxSettingsPath: null,
      launchArgs: form.launchArgs,
      useShareArchive: form.useShareArchive,
      autoLaunchOverlays: form.autoLaunchOverlays,
      notes: form.notes,
      lastLaunchedAt: null,
      lastNormalLaunchAt: null,
      createdAt: "",
    };
    return buildLaunchArgs(
      fakeProfile,
      form.useShareArchive ? "shareArchive" : "normal",
    );
  }, [form]);

  const handleSave = async () => {
    if (!form.label.trim()) {
      notify("warn", "Account label is required.");
      return;
    }
    const payload: CreateAccountInput = {
      label: form.label.trim(),
      provider: form.provider,
      localDatMode: form.localDatMode,
      localDatPath:
        form.localDatMode === "custom"
          ? form.localDatPath.trim() || null
          : undefined,
      launchArgs: form.launchArgs,
      useShareArchive: form.useShareArchive,
      autoLaunchOverlays: form.autoLaunchOverlays,
      notes: form.notes,
    };

    try {
      if (form.id) {
        await window.gw2Manager.updateAccount({ id: form.id, ...payload });
        notify("ok", `Updated account "${payload.label}".`);
      } else {
        await window.gw2Manager.createAccount(payload);
        notify("ok", `Created account "${payload.label}".`);
      }
      onAccountsChange(await window.gw2Manager.listAccounts());
      setModalOpen(false);
    } catch (error) {
      notify(
        "err",
        error instanceof Error ? error.message : "Failed saving account.",
      );
    }
  };

  const handleDelete = async (account: AccountProfile) => {
    const confirmed = window.confirm(
      `Delete account profile "${account.label}"?${account.localDatMode === "isolated" ? " Its isolated Local.dat copy will also be deleted." : ""}`,
    );
    if (!confirmed) return;
    await window.gw2Manager.deleteAccount(account.id, true);
    onAccountsChange(await window.gw2Manager.listAccounts());
    notify("ok", `Deleted "${account.label}".`);
  };

  const handleImportLocalDat = async (account: AccountProfile) => {
    const filePath = await window.gw2Manager.selectFile({
      name: "GW2 Local.dat",
      extensions: ["dat"],
    });
    if (!filePath) return;
    try {
      await window.gw2Manager.importLocalDat(account.id, filePath);
      onAccountsChange(await window.gw2Manager.listAccounts());
      notify("ok", `Imported Local.dat for "${account.label}".`);
    } catch (error) {
      notify(
        "err",
        error instanceof Error ? error.message : "Failed importing Local.dat.",
      );
    }
  };

  const handleImportGfx = async (account: AccountProfile) => {
    const filePath = await window.gw2Manager.selectFile({
      name: "GW2 GFXSettings XML",
      extensions: ["xml"],
    });
    if (!filePath) return;
    try {
      await window.gw2Manager.importGfxSettings(account.id, filePath);
      onAccountsChange(await window.gw2Manager.listAccounts());
      notify("ok", `Imported GFXSettings.xml for "${account.label}".`);
    } catch (error) {
      notify(
        "err",
        error instanceof Error
          ? error.message
          : "Failed importing GFXSettings.xml.",
      );
    }
  };

  const handleClearGfx = async (account: AccountProfile) => {
    try {
      await window.gw2Manager.clearGfxSettings(account.id);
      onAccountsChange(await window.gw2Manager.listAccounts());
      notify("ok", `Cleared custom GFXSettings.xml for "${account.label}".`);
    } catch (error) {
      notify(
        "err",
        error instanceof Error
          ? error.message
          : "Failed clearing GFXSettings.xml.",
      );
    }
  };

  const handleCopyDatFrom = async (
    targetAccount: AccountProfile,
    sourceAccountId: string,
  ) => {
    if (!sourceAccountId) return;
    const confirmed = window.confirm(
      `Overwrite "${targetAccount.label}" Local.dat with a copy from the selected account? Saved login credentials in the target Local.dat will be replaced (a backup is kept).`,
    );
    if (!confirmed) return;
    const res = await window.gw2Manager.copyLocalDatTemplate(
      sourceAccountId,
      targetAccount.id,
    );
    notify(res.ok ? "ok" : "err", res.message);
    if (res.ok) {
      onAccountsChange(await window.gw2Manager.listAccounts());
    }
  };

  const handleLaunch = async (account: AccountProfile, mode: LaunchMode) => {
    setBusyId(account.id);
    try {
      const res = await window.gw2Manager.launchAccount(account.id, mode);
      onAccountsChange(await window.gw2Manager.listAccounts());
      if (res.ok) {
        notify(
          res.warnings.length > 0 ? "warn" : "ok",
          res.warnings.length > 0
            ? `${res.message} ${res.warnings[0]}`
            : res.message,
        );
      } else {
        notify("err", res.message);
      }
    } finally {
      setBusyId(null);
    }
  };

  const toggleFlag = (flag: string) => {
    const tokens = flag.split(/\s+/).filter(Boolean);
    const hasAll = tokens.every((t) => form.launchArgs.includes(t));
    if (hasAll) {
      setForm({
        ...form,
        launchArgs: form.launchArgs.filter((t) => !tokens.includes(t)),
      });
    } else {
      setForm({
        ...form,
        launchArgs: [...form.launchArgs, ...tokens],
      });
    }
  };

  const toggleOverlay = (overlayId: OverlayAddonId) => {
    const exists = form.autoLaunchOverlays.includes(overlayId);
    setForm({
      ...form,
      autoLaunchOverlays: exists
        ? form.autoLaunchOverlays.filter((id) => id !== overlayId)
        : [...form.autoLaunchOverlays, overlayId],
    });
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Accounts</h1>
          <p className="page-subtitle">
            Manage multiple Guild Wars 2 profiles with isolated{" "}
            <span className="mono">Local.dat</span> files. No passwords are
            stored by this app.
          </p>
        </div>
        <div className="header-actions">
          <button className="btn btn-primary" onClick={openCreate}>
            <Plus size={14} /> Add Account
          </button>
        </div>
      </div>

      {!clientValid && (
        <div className="alert alert-warn" style={{ marginBottom: 14 }}>
          Configure a valid Guild Wars 2 client path on the Client page before
          launching accounts.
        </div>
      )}

      {accounts.length === 0 ? (
        <div className="card empty-state">
          <ShieldCheck
            size={28}
            style={{ color: "var(--text-dim)", marginBottom: 8 }}
          />
          <p style={{ margin: "0 0 12px" }}>
            No account profiles yet. Add your main account and any alt accounts
            to launch them with custom flags and overlays.
          </p>
          <button className="btn btn-primary" onClick={openCreate}>
            <Plus size={14} /> Add First Account
          </button>
        </div>
      ) : (
        <div className="grid-2">
          {accounts.map((account) => (
            <div key={account.id} className="card" style={{ marginTop: 0 }}>
              <div className="row-between" style={{ marginBottom: 6 }}>
                <h3 className="card-title" style={{ margin: 0 }}>
                  {account.label}
                </h3>
                <div className="row-gap" style={{ gap: 5 }}>
                  <ProviderBadge provider={account.provider} />
                  <span className="badge badge-muted">
                    {account.localDatMode}
                  </span>
                </div>
              </div>

              {account.notes && (
                <p className="card-desc" style={{ marginBottom: 8 }}>
                  {account.notes}
                </p>
              )}

              <div
                className="mono"
                style={{
                  fontSize: 11,
                  color: "var(--text-dim)",
                  marginBottom: 6,
                  wordBreak: "break-all",
                }}
              >
                Local.dat: {account.localDatPath ?? "Not set"}
              </div>

              <div className="row-gap" style={{ marginBottom: 8 }}>
                {healthById[account.id]?.localDat.exists ? (
                  <span className="badge badge-ok">
                    .dat ready (
                    {Math.round(
                      (healthById[account.id]?.localDat.sizeBytes ?? 0) / 1024,
                    )}{" "}
                    KB)
                  </span>
                ) : (
                  <span className="badge badge-warn">.dat missing</span>
                )}
                {healthById[account.id]?.gfxSettings.exists ? (
                  <span className="badge badge-info">Custom GFX XML</span>
                ) : (
                  <span className="badge badge-muted">Default GFX</span>
                )}
                {apiById[account.id]?.hasKey && (
                  <span
                    className="badge badge-ok"
                    title={
                      apiById[account.id]?.permissions.length
                        ? `Permissions: ${apiById[account.id]?.permissions.join(", ")}`
                        : "Encrypted via Electron safeStorage"
                    }
                  >
                    <KeyRound size={10} />{" "}
                    {apiById[account.id]?.gw2Name ?? "API Linked"}
                  </span>
                )}
              </div>

              <div className="row-gap" style={{ marginBottom: 10 }}>
                {account.autoLaunchOverlays.map((ov) => (
                  <span key={ov} className="badge badge-info">
                    +{ov}
                  </span>
                ))}
                {account.launchArgs.length > 0 && (
                  <span className="badge badge-muted mono">
                    {account.launchArgs.join(" ")}
                  </span>
                )}
              </div>

              <div
                className="card-desc"
                style={{ fontSize: 11, marginBottom: 12 }}
              >
                Last launched:{" "}
                {account.lastLaunchedAt
                  ? new Date(account.lastLaunchedAt).toLocaleString()
                  : "Never"}
                {account.lastNormalLaunchAt && (
                  <>
                    {" · "}Normal:{" "}
                    {new Date(account.lastNormalLaunchAt).toLocaleDateString()}
                  </>
                )}
              </div>

              <div className="row-gap">
                <button
                  className="btn btn-primary btn-sm"
                  disabled={!clientValid || busyId === account.id}
                  onClick={() =>
                    void handleLaunch(
                      account,
                      account.useShareArchive ? "shareArchive" : "normal",
                    )
                  }
                >
                  <Play size={13} /> Launch
                </button>
                <button
                  className="btn btn-sm"
                  disabled={!clientValid || busyId === account.id}
                  onClick={() => void handleLaunch(account, "normal")}
                  title="Launch writable normal mode for patching or updating saved login"
                >
                  Normal / Patch
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => void handleImportLocalDat(account)}
                  title="Import an existing Local.dat"
                >
                  <FileUp size={13} /> Import .dat
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => void handleImportGfx(account)}
                  title="Import a per-account GFXSettings.xml profile"
                >
                  <Sliders size={13} /> GFX XML
                </button>
                {account.gfxSettingsPath && (
                  <button
                    className="btn btn-sm"
                    onClick={() => void handleClearGfx(account)}
                    title="Remove custom GFXSettings.xml and revert to default"
                  >
                    <X size={13} /> Clear GFX
                  </button>
                )}
                {accounts.length > 1 && (
                  <select
                    className="select"
                    style={{
                      width: "auto",
                      padding: "3px 6px",
                      fontSize: 11.5,
                    }}
                    defaultValue=""
                    onChange={(e) => {
                      const sourceId = e.target.value;
                      e.target.value = "";
                      void handleCopyDatFrom(account, sourceId);
                    }}
                  >
                    <option value="">Sync .dat from...</option>
                    {accounts
                      .filter((other) => other.id !== account.id)
                      .map((other) => (
                        <option key={other.id} value={other.id}>
                          {other.label}
                        </option>
                      ))}
                  </select>
                )}
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setApiKeyInput("");
                    setApiModalAccount(account);
                  }}
                  title="Optional read-only GW2 API key (encrypted via OS safeStorage)"
                >
                  <KeyRound size={13} /> API Key
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => openEdit(account)}
                  title="Edit"
                >
                  <Edit3 size={13} />
                </button>
                <button
                  className="btn btn-danger btn-sm"
                  style={{ marginLeft: "auto" }}
                  onClick={() => void handleDelete(account)}
                  title="Delete"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div className="modal">
            <div className="modal-header">
              <h2 className="card-title" style={{ margin: 0, fontSize: 16 }}>
                {form.id ? "Edit Account Profile" : "New Account Profile"}
              </h2>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="field">
              <label>Label</label>
              <input
                className="input"
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                placeholder="e.g. Main (ArenaNet) or Alt 1"
              />
            </div>

            <div className="grid-2" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <div className="field">
                <label>Provider</label>
                <select
                  className="select"
                  value={form.provider}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      provider: e.target.value as AccountProvider,
                    })
                  }
                >
                  <option value="arenanet">ArenaNet</option>
                  <option value="steam">Steam (-provider Steam)</option>
                  <option value="epic">Epic (-provider Epic)</option>
                </select>
              </div>

              <div className="field">
                <label>Local.dat Mode</label>
                <select
                  className="select"
                  value={form.localDatMode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      localDatMode: e.target.value as LocalDatMode,
                    })
                  }
                >
                  <option value="isolated">Isolated copy (per account)</option>
                  <option value="shared-default">Shared default APPDATA</option>
                  <option value="custom">Custom file path</option>
                </select>
              </div>
            </div>

            {form.localDatMode === "custom" && (
              <div className="field">
                <label>Custom Local.dat Path</label>
                <div className="input-row">
                  <input
                    className="input mono"
                    value={form.localDatPath}
                    onChange={(e) =>
                      setForm({ ...form, localDatPath: e.target.value })
                    }
                    placeholder="Path to Local.dat"
                  />
                  <button
                    className="btn"
                    type="button"
                    onClick={async () => {
                      const picked = await window.gw2Manager.selectFile({
                        name: "Local.dat",
                        extensions: ["dat"],
                      });
                      if (picked) setForm({ ...form, localDatPath: picked });
                    }}
                  >
                    Browse
                  </button>
                </div>
              </div>
            )}

            <div className="field">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={form.useShareArchive}
                  onChange={(e) =>
                    setForm({ ...form, useShareArchive: e.target.checked })
                  }
                />
                Default to <span className="mono">-shareArchive</span>{" "}
                (read-only multi-client mode)
              </label>
            </div>

            <div className="field">
              <label>Auto-Launch Overlays</label>
              <div className="row-gap">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={form.autoLaunchOverlays.includes("blish-hud")}
                    onChange={() => toggleOverlay("blish-hud")}
                  />
                  Blish HUD
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={form.autoLaunchOverlays.includes("gw2taco")}
                    onChange={() => toggleOverlay("gw2taco")}
                  />
                  GW2TacO
                </label>
              </div>
            </div>

            <div className="field">
              <label>Launch Flags</label>
              <div className="chip-group" style={{ marginBottom: 8 }}>
                {COMMON_LAUNCH_FLAGS.map((entry) => {
                  const tokens = entry.flag.split(/\s+/);
                  const active = tokens.every((t) =>
                    form.launchArgs.includes(t),
                  );
                  return (
                    <button
                      type="button"
                      key={entry.flag}
                      className={`chip ${active ? "active" : ""}`}
                      title={entry.description}
                      onClick={() => toggleFlag(entry.flag)}
                    >
                      {entry.label}
                    </button>
                  );
                })}
              </div>
              <div className="input-row">
                <input
                  className="input mono"
                  value={customArg}
                  onChange={(e) => setCustomArg(e.target.value)}
                  placeholder="Add custom flag (e.g. -bmp)"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && customArg.trim()) {
                      e.preventDefault();
                      setForm({
                        ...form,
                        launchArgs: [
                          ...form.launchArgs,
                          ...customArg.trim().split(/\s+/),
                        ],
                      });
                      setCustomArg("");
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    if (!customArg.trim()) return;
                    setForm({
                      ...form,
                      launchArgs: [
                        ...form.launchArgs,
                        ...customArg.trim().split(/\s+/),
                      ],
                    });
                    setCustomArg("");
                  }}
                >
                  Add
                </button>
              </div>
              <div
                className="mono row-between"
                style={{
                  marginTop: 8,
                  padding: "6px 8px",
                  borderRadius: 6,
                  background: "var(--bg-input)",
                  border: "1px solid var(--border)",
                  fontSize: 11.5,
                  color: "var(--text-muted)",
                }}
              >
                <span style={{ wordBreak: "break-all" }}>
                  Args:{" "}
                  {previewArgs.length > 0 ? previewArgs.join(" ") : "(none)"}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    void navigator.clipboard.writeText(previewArgs.join(" "));
                    notify("ok", "Copied launch args.");
                  }}
                >
                  <Copy size={12} />
                </button>
              </div>
            </div>

            <div className="field">
              <label>Notes</label>
              <textarea
                className="textarea"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Optional reminder (do NOT paste passwords here)"
              />
            </div>

            <div className="modal-footer">
              <button className="btn" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={() => void handleSave()}
              >
                Save Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {apiModalAccount && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setApiModalAccount(null);
          }}
        >
          <div className="modal" style={{ maxWidth: 460 }}>
            <div className="modal-header">
              <h2 className="card-title" style={{ margin: 0, fontSize: 16 }}>
                Read-Only GW2 API Key — {apiModalAccount.label}
              </h2>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setApiModalAccount(null)}
              >
                <X size={16} />
              </button>
            </div>
            <p className="card-desc" style={{ marginBottom: 12 }}>
              Stored encrypted via Electron{" "}
              <span className="mono">safeStorage</span> (never written to{" "}
              <span className="mono">config.json</span>). Recommended scope:
              read-only <span className="mono">account</span>.
            </p>
            {apiById[apiModalAccount.id]?.hasKey && (
              <div
                className="alert alert-info"
                style={{ marginBottom: 12, fontSize: 12 }}
              >
                <div>
                  <strong>
                    {apiById[apiModalAccount.id]?.gw2Name ?? "Key stored"}
                  </strong>
                  {apiById[apiModalAccount.id]?.permissions.length ? (
                    <div
                      className="mono"
                      style={{ fontSize: 11, marginTop: 2 }}
                    >
                      Scopes:{" "}
                      {apiById[apiModalAccount.id]?.permissions.join(", ")}
                    </div>
                  ) : null}
                  {apiById[apiModalAccount.id]?.error && (
                    <div style={{ color: "var(--warn)", marginTop: 4 }}>
                      {apiById[apiModalAccount.id]?.error}
                    </div>
                  )}
                </div>
              </div>
            )}
            <div className="field">
              <label>
                {apiById[apiModalAccount.id]?.hasKey
                  ? "Replace API Key"
                  : "GW2 API Key"}
              </label>
              <input
                className="input mono"
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXXXXXXXXXX"
              />
            </div>
            <div
              className="row-gap"
              style={{ justifyContent: "space-between" }}
            >
              <div className="row-gap">
                {apiById[apiModalAccount.id]?.hasKey && (
                  <>
                    <button
                      className="btn btn-sm"
                      disabled={apiBusy}
                      onClick={() =>
                        void handleRefreshApiKey(apiModalAccount.id)
                      }
                    >
                      <RefreshCw size={12} /> Refresh
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      disabled={apiBusy}
                      onClick={() => void handleClearApiKey(apiModalAccount.id)}
                    >
                      <Trash2 size={12} /> Remove
                    </button>
                  </>
                )}
              </div>
              <div className="row-gap">
                <button
                  className="btn"
                  onClick={() => setApiModalAccount(null)}
                >
                  Cancel
                </button>
                <button
                  className="btn btn-primary"
                  disabled={apiBusy || apiKeyInput.trim().length < 20}
                  onClick={() => void handleSaveApiKey()}
                >
                  Save Encrypted
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ProviderBadge({ provider }: { provider: AccountProvider }) {
  switch (provider) {
    case "arenanet":
      return <span className="badge badge-ok">ArenaNet</span>;
    case "steam":
      return <span className="badge badge-info">Steam</span>;
    case "epic":
      return <span className="badge badge-warn">Epic</span>;
    default: {
      const exhaustive: never = provider;
      throw new Error(`Unhandled provider: ${String(exhaustive)}`);
    }
  }
}
