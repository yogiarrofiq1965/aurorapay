"use client";

import { useState } from "react";
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { formatDateTimeWib } from "@/lib/format";
import type { ApiKeyItem, AuditLogItem, ThemePref } from "@/types";
import { ThemeToggle } from "@/components/theme-toggle";

interface SecuritySectionProps {
  accessToken: string;
  hasPin: boolean;
  pinLockedUntil: string | null;
  apiKeys: ApiKeyItem[];
  auditLogs: AuditLogItem[];
  onThemeSync: (theme: ThemePref) => void;
  onRefresh: () => Promise<void>;
}

export function SecuritySection({
  accessToken,
  hasPin,
  pinLockedUntil,
  apiKeys,
  auditLogs,
  onThemeSync,
  onRefresh,
}: SecuritySectionProps) {
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [savingPin, setSavingPin] = useState(false);
  const [pinMsg, setPinMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [newKeyName, setNewKeyName] = useState("");
  const [creatingKey, setCreatingKey] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinMsg(null);
    if (!/^\d{6}$/.test(pin) || pin !== confirmPin) {
      setPinMsg({ type: "error", text: "PIN dan konfirmasi PIN harus sama dan tepat 6 digit angka." });
      return;
    }

    setSavingPin(true);
    try {
      const res = await fetch("/api/settings/pin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ pin, confirm_pin: confirmPin }),
      });
      const json = (await res.json()) as { message?: string };
      if (!res.ok) {
        setPinMsg({ type: "error", text: json.message || "Gagal menyimpan PIN." });
        return;
      }
      setPinMsg({ type: "success", text: "PIN pencairan AuroraPay 6 digit berhasil disimpan (bcrypt)." });
      setPin("");
      setConfirmPin("");
      await onRefresh();
    } finally {
      setSavingPin(false);
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    setCreatingKey(true);
    setRevealedKey(null);
    try {
      const res = await fetch("/api/api-keys", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ name: newKeyName.trim() }),
      });
      const json = (await res.json()) as { secret_key?: string };
      if (res.ok && json.secret_key) {
        setRevealedKey(json.secret_key);
        setNewKeyName("");
        await onRefresh();
      }
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeKey = async (id: string) => {
    await fetch(`/api/api-keys?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    await onRefresh();
  };

  const handleCopyKey = async () => {
    if (!revealedKey) return;
    await navigator.clipboard.writeText(revealedKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const isLocked = pinLockedUntil ? new Date(pinLockedUntil) > new Date() : false;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* PIN Pencairan AuroraPay */}
        <div className="aurora-card rounded-2xl p-6">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-gradient-to-br from-violet-500/20 to-indigo-500/20 p-2.5 text-violet-600 dark:text-violet-300">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  PIN Pencairan AuroraPay
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Hash bcrypt (pgcrypto) • Terpisah dari PIN e-wallet/m-banking
                </p>
              </div>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                hasPin
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
              }`}
            >
              {hasPin ? "PIN Aktif" : "Belum Diatur"}
            </span>
          </div>

          {isLocked && (
            <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
              PIN terkunci sementara karena 5x percobaan salah. Dibuka kembali pada{" "}
              <strong>{formatDateTimeWib(pinLockedUntil)}</strong>.
            </div>
          )}

          {pinMsg && (
            <div
              className={`mt-4 flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                pinMsg.type === "success"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
              }`}
            >
              {pinMsg.type === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{pinMsg.text}</span>
            </div>
          )}

          <form onSubmit={handleSavePin} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {hasPin ? "PIN Baru (6 Digit)" : "Buat PIN (6 Digit)"}
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="••••••"
                  className="w-full rounded-xl border border-slate-300/80 bg-white/80 px-3 py-2.5 text-center font-mono tracking-[0.4em] text-slate-900 dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Konfirmasi PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="••••••"
                  className="w-full rounded-xl border border-slate-300/80 bg-white/80 px-3 py-2.5 text-center font-mono tracking-[0.4em] text-slate-900 dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={savingPin}
              className="aurora-btn inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {savingPin && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan PIN AuroraPay
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Preferensi Tema
              </div>
              <div className="text-[11px] text-slate-500">
                Disinkronkan ke <code>profiles.theme_pref</code>
              </div>
            </div>
            <ThemeToggle onSelect={onThemeSync} />
          </div>
        </div>

        {/* API Keys */}
        <div className="aurora-card rounded-2xl p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <div className="rounded-xl bg-gradient-to-br from-cyan-500/20 to-indigo-500/20 p-2.5 text-cyan-600 dark:text-cyan-300">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">API Keys</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Untuk autentikasi endpoint <code>POST /api/v1/payments</code>
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateApiKey} className="flex gap-2">
            <input
              type="text"
              required
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="Nama key (mis. Toko Online)"
              className="flex-1 rounded-xl border border-slate-300/80 bg-white/80 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
            />
            <button
              type="submit"
              disabled={creatingKey}
              className="aurora-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shrink-0"
            >
              {creatingKey ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              Buat Key
            </button>
          </form>

          {revealedKey && (
            <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
              <div className="font-semibold text-emerald-800 dark:text-emerald-200 mb-1">
                Simpan sekarang — secret key ini hanya ditampilkan sekali:
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-lg bg-slate-950 px-2.5 py-1.5 font-mono text-cyan-200">
                  {revealedKey}
                </code>
                <button
                  type="button"
                  onClick={handleCopyKey}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-500"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copied ? "Disalin" : "Salin"}
                </button>
              </div>
            </div>
          )}

          <div className="mt-4 space-y-2">
            {apiKeys.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">Belum ada API key dibuat.</p>
            ) : (
              apiKeys.map((k) => (
                <div
                  key={k.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white/50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/50"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                      {k.name}
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                          k.is_active
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-slate-500/15 text-slate-500"
                        }`}
                      >
                        {k.is_active ? "Aktif" : "Dicabut"}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {k.key_prefix}••••••••
                    </div>
                  </div>
                  {k.is_active && (
                    <button
                      type="button"
                      onClick={() => handleRevokeKey(k.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-600 transition"
                      title="Cabut API Key"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Audit Trail */}
      <div className="aurora-card rounded-2xl p-6">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">
          Audit Trail Aktivitas (WIB)
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
          Rekam jejak transaksi, pencairan, perubahan PIN, dan API key.
        </p>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">Belum ada log aktivitas.</p>
        ) : (
          <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
            {auditLogs.slice(0, 12).map((log) => (
              <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                  {log.action}
                </span>
                <span className="text-[11px] text-slate-500">{formatDateTimeWib(log.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
