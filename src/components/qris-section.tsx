"use client";

import { useState } from "react";
import { CheckCircle2, Info, Loader2, QrCode, Trash2, UploadCloud } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/types";

interface QrisSectionProps {
  accessToken: string;
  profile: Profile;
  onRefresh: () => Promise<void>;
}

export function QrisSection({ accessToken, profile, onRefresh }: QrisSectionProps) {
  const [merchantName, setMerchantName] = useState(profile.qris_merchant_name || "");
  const [savingName, setSavingName] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const supabase = createClient();
  const qrisPublicUrl = profile.qris_image_path
    ? supabase.storage.from("qris-uploads").getPublicUrl(profile.qris_image_path).data.publicUrl
    : null;

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setSavingName(true);
    try {
      const res = await fetch("/api/settings/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ qris_merchant_name: merchantName.trim() }),
      });
      const json = (await res.json()) as { message?: string };
      if (!res.ok) {
        setMessage({ type: "error", text: json.message || "Gagal menyimpan nama merchant." });
        return;
      }
      setMessage({ type: "success", text: "Nama merchant QRIS berhasil diperbarui." });
      await onRefresh();
    } finally {
      setSavingName(false);
    }
  };

  const handleUploadQris = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setMessage({ type: "error", text: "Format file harus PNG, JPG, atau WebP." });
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setMessage({ type: "error", text: "Ukuran gambar maksimal 2 MB." });
      return;
    }

    setMessage(null);
    setUploading(true);
    try {
      const ext = file.name.split(".").pop() || "png";
      const filePath = `${profile.id}/qris-${Date.now()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from("qris-uploads")
        .upload(filePath, file, { upsert: true });

      if (uploadErr) {
        setMessage({ type: "error", text: uploadErr.message });
        return;
      }

      const res = await fetch("/api/settings/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ qris_image_path: filePath }),
      });

      if (!res.ok) {
        setMessage({ type: "error", text: "Upload berhasil, tetapi gagal menyimpan path ke profil." });
        return;
      }

      setMessage({
        type: "success",
        text: "QRIS pribadi berhasil diunggah! Mode passthrough siap digunakan.",
      });
      await onRefresh();
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleRemoveQris = async () => {
    setMessage(null);
    setUploading(true);
    try {
      if (profile.qris_image_path) {
        await supabase.storage.from("qris-uploads").remove([profile.qris_image_path]);
      }
      await fetch("/api/settings/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ qris_image_path: null }),
      });
      setMessage({ type: "success", text: "Gambar QRIS pribadi dihapus. Default kembali ke mode platform." });
      await onRefresh();
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="aurora-card rounded-2xl p-6">
        <div className="flex items-center gap-2.5">
          <div className="rounded-xl bg-gradient-to-br from-cyan-500/20 to-emerald-500/20 p-2.5 text-cyan-600 dark:text-cyan-300">
            <QrCode className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Custom Nama Merchant QRIS
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Nama yang tampil di metadata transaksi QRIS pelanggan.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveName} className="mt-5 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Nama Merchant QRIS
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={merchantName}
              onChange={(e) => setMerchantName(e.target.value)}
              placeholder="Contoh: Toko Kopi Aurora"
              className="w-full rounded-xl border border-slate-300/80 bg-white/80 px-3 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20 dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
            />
          </div>
          <button
            type="submit"
            disabled={savingName}
            className="aurora-btn inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {savingName && <Loader2 className="h-4 w-4 animate-spin" />}
            Simpan Nama Merchant
          </button>
        </form>

        <div className="mt-6 rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4 text-xs text-cyan-900 dark:text-cyan-200 space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold">
            <Info className="h-4 w-4" />
            Perbedaan Mode Platform vs Passthrough
          </div>
          <p>
            <strong>Mode Platform:</strong> Dana tercatat di <code>pending_balance</code>, lalu
            setelah jadwal settlement WIB masuk ke <code>available_balance</code> dan dapat dicairkan.
          </p>
          <p>
            <strong>Mode Passthrough:</strong> Pembeli scan QRIS DANA Bisnis / GoPay Merchant Anda.
            Dana langsung masuk ke rekening merchant milik Anda — <strong>tidak</strong> mengendap di
            saldo internal platform.
          </p>
        </div>

        {message && (
          <div
            className={`mt-4 flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs ${
              message.type === "success"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{message.text}</span>
          </div>
        )}
      </div>

      <div className="aurora-card rounded-2xl p-6 flex flex-col">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          Upload QRIS Milik Sendiri (Passthrough)
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Unggah gambar QRIS dari DANA Bisnis atau GoPay Merchant ke Supabase Storage (<code>qris-uploads</code>).
        </p>

        <div className="mt-5 flex-1 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300/80 bg-slate-50/60 p-6 text-center dark:border-slate-700 dark:bg-slate-900/40">
          {qrisPublicUrl ? (
            <div className="space-y-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrisPublicUrl}
                alt={`QRIS ${profile.qris_merchant_name}`}
                className="mx-auto max-h-60 rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
              />
              <div className="flex flex-wrap items-center justify-center gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900">
                  <UploadCloud className="h-3.5 w-3.5" />
                  Ganti Gambar
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handleUploadQris}
                    disabled={uploading}
                  />
                </label>
                <button
                  type="button"
                  onClick={handleRemoveQris}
                  disabled={uploading}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus
                </button>
              </div>
            </div>
          ) : (
            <label className="cursor-pointer flex flex-col items-center gap-3">
              <div className="rounded-2xl bg-gradient-to-br from-emerald-500/20 to-indigo-500/20 p-4 text-emerald-600 dark:text-emerald-300">
                {uploading ? (
                  <Loader2 className="h-7 w-7 animate-spin" />
                ) : (
                  <UploadCloud className="h-7 w-7" />
                )}
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Klik untuk unggah gambar QRIS
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  PNG, JPG, atau WebP • Maksimal 2 MB
                </p>
              </div>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={handleUploadQris}
                disabled={uploading}
              />
            </label>
          )}
        </div>
      </div>
    </div>
  );
}
