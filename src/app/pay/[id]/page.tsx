"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  QrCode,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { AuroraLogo } from "@/components/aurora-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { formatDateTimeWib, formatRupiah } from "@/lib/format";

interface CheckoutData {
  id: string;
  external_id: string;
  amount: number;
  method: string;
  qris_mode: "platform" | "passthrough";
  status: "pending" | "paid" | "settled" | "expired" | "failed";
  merchant_name: string;
  description: string;
  qris_image_url: string | null;
  settled_at_wib: string | null;
  created_at: string;
}

export default function CheckoutPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;

  const [data, setData] = useState<CheckoutData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedAmount, setCopiedAmount] = useState(false);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setInterval> | null = null;

    const stopPolling = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    const runCheck = async () => {
      if (!id || !active) return;
      try {
        const res = await fetch(`/api/pay/${encodeURIComponent(id)}`, { cache: "no-store" });
        const json = (await res.json()) as { data?: CheckoutData; message?: string };
        if (!active) return;
        if (!res.ok || !json.data) {
          setError(json.message || "Tagihan tidak ditemukan.");
          setLoading(false);
          if (res.status === 400 || res.status === 404) {
            stopPolling();
          }
          return;
        }
        setData(json.data);
        setError(null);
        setLoading(false);
        if (["paid", "settled", "expired", "failed"].includes(json.data.status)) {
          stopPolling();
        }
      } catch {
        if (active) {
          setError("Gagal memuat data pembayaran.");
          setLoading(false);
        }
      }
    };

    void runCheck();
    timer = setInterval(() => {
      void runCheck();
    }, 5000);

    return () => {
      active = false;
      stopPolling();
    };
  }, [id]);

  const handleCopyAmount = async () => {
    if (!data) return;
    await navigator.clipboard.writeText(String(data.amount));
    setCopiedAmount(true);
    setTimeout(() => setCopiedAmount(false), 2000);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="mx-auto flex w-full max-w-2xl items-center justify-between px-4 py-5">
        <Link href="/">
          <AuroraLogo size="sm" />
        </Link>
        <ThemeToggle compact />
      </header>

      <main className="flex-1 flex items-start justify-center px-4 pb-12 pt-4">
        <div className="w-full max-w-md aurora-border rounded-3xl p-6 sm:p-7 shadow-2xl shadow-indigo-500/10">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3">
              <Loader2 className="h-7 w-7 animate-spin text-cyan-500" />
              <p className="text-sm text-slate-500">Memuat tagihan...</p>
            </div>
          ) : error || !data ? (
            <div className="py-12 text-center">
              <XCircle className="mx-auto h-10 w-10 text-rose-500 mb-3" />
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                Tagihan Tidak Ditemukan
              </h1>
              <p className="mt-1.5 text-sm text-slate-500">{error}</p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="text-center">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold text-cyan-700 dark:text-cyan-300">
                  <QrCode className="h-3.5 w-3.5" />
                  Pembayaran QRIS • {data.qris_mode}
                </span>
                <h1 className="mt-3 text-xl font-bold text-slate-900 dark:text-white">
                  {data.merchant_name}
                </h1>
                {data.description && (
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {data.description}
                  </p>
                )}
              </div>

              {/* Amount Card */}
              <div className="rounded-2xl bg-slate-100/80 p-4 text-center dark:bg-slate-900/70">
                <div className="text-xs text-slate-500 dark:text-slate-400">Total Pembayaran</div>
                <div className="mt-1 flex items-center justify-center gap-2">
                  <span className="text-3xl font-extrabold font-mono text-slate-900 dark:text-white">
                    {formatRupiah(data.amount)}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyAmount}
                    title="Salin nominal"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white transition"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                </div>
                {copiedAmount && (
                  <div className="mt-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                    Nominal disalin!
                  </div>
                )}
                <div className="mt-2 font-mono text-[11px] text-slate-500">
                  Ref: {data.external_id}
                </div>
              </div>

              {/* Status Banner */}
              {data.status === "paid" || data.status === "settled" ? (
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-center">
                  <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500 mb-2" />
                  <div className="text-base font-bold text-emerald-800 dark:text-emerald-200">
                    Pembayaran Berhasil
                  </div>
                  <p className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-300/80">
                    Status: <strong>{data.status}</strong>
                    {data.settled_at_wib ? ` • ${data.settled_at_wib}` : ""}
                  </p>
                </div>
              ) : data.status === "expired" || data.status === "failed" ? (
                <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-center">
                  <XCircle className="mx-auto h-10 w-10 text-rose-500 mb-2" />
                  <div className="text-base font-bold text-rose-800 dark:text-rose-200">
                    Tagihan {data.status === "expired" ? "Kedaluwarsa" : "Gagal"}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200">
                    <Clock className="h-4 w-4 animate-pulse" />
                    Menunggu pembayaran • diperbarui otomatis
                  </div>

                  {data.qris_image_url ? (
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 text-center shadow-sm">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={data.qris_image_url}
                        alt={`QRIS ${data.merchant_name}`}
                        className="mx-auto max-h-72 rounded-lg"
                      />
                      <p className="mt-3 text-xs text-slate-600">
                        Scan menggunakan DANA, GoPay, OVO, ShopeePay, LinkAja, atau M-Banking Anda.
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-slate-300/80 p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                      Merchant belum mengunggah gambar QRIS pribadi. Silakan konfirmasi pembayaran
                      dengan <strong>{data.merchant_name}</strong> atau gunakan webhook pembayaran.
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                  AuroraPay Secured
                </span>
                <span>{formatDateTimeWib(data.created_at)}</span>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
