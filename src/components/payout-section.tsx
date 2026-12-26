"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import {
  EWALLET_PROVIDERS,
  MBANKING_PROVIDERS,
  PAYOUT_TRANSFER_FEE,
  type Payout,
  type PayoutChannelType,
  type PayoutProviderMode,
  type PayoutScheduleType,
  type Wallet,
} from "@/types";
import {
  formatDateTimeWib,
  formatRupiah,
  generateIdempotencyKey,
  maskAccountNumber,
} from "@/lib/format";

interface PayoutSectionProps {
  accessToken: string;
  wallet: Wallet;
  payouts: Payout[];
  hasPin: boolean;
  providerMode: PayoutProviderMode;
  providerName?: "mock" | "xendit" | "generic";
  onGoToSecurity: () => void;
  onRefresh: () => Promise<void>;
}

export function PayoutSection({
  accessToken,
  wallet,
  payouts,
  hasPin,
  providerMode,
  providerName = "mock",
  onGoToSecurity,
  onRefresh,
}: PayoutSectionProps) {
  const [scheduleType, setScheduleType] = useState<PayoutScheduleType>("realtime");
  const [channelType, setChannelType] = useState<PayoutChannelType>("ewallet");
  const [providerCode, setProviderCode] = useState<string>("DANA");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolderName, setAccountHolderName] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [pin, setPin] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const providers = channelType === "ewallet" ? EWALLET_PROVIDERS : MBANKING_PROVIDERS;
  const parsedAmount = Number(amountInput.replace(/[^\d]/g, "")) || 0;
  const totalDebit = parsedAmount > 0 ? parsedAmount + PAYOUT_TRANSFER_FEE : 0;
  const insufficient = parsedAmount > 0 && wallet.available_balance < totalDebit;

  const handleChannelChange = (next: PayoutChannelType) => {
    setChannelType(next);
    setProviderCode(next === "ewallet" ? "DANA" : "BCA");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!hasPin) {
      setFeedback({
        type: "error",
        text: "PIN pencairan AuroraPay belum diatur. Buka tab Keamanan & API terlebih dahulu.",
      });
      return;
    }

    if (parsedAmount < 1000) {
      setFeedback({ type: "error", text: "Nominal pencairan minimal Rp1.000." });
      return;
    }

    if (wallet.available_balance < parsedAmount + PAYOUT_TRANSFER_FEE) {
      setFeedback({
        type: "error",
        text: `Saldo tersedia tidak cukup. Dibutuhkan ${formatRupiah(
          parsedAmount + PAYOUT_TRANSFER_FEE
        )} (termasuk biaya transfer Rp1.500).`,
      });
      return;
    }

    if (!/^\d{6}$/.test(pin)) {
      setFeedback({ type: "error", text: "PIN AuroraPay harus berupa tepat 6 digit angka." });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/payouts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          channel_type: channelType,
          provider_code: providerCode,
          account_number: accountNumber.trim(),
          account_holder_name: accountHolderName.trim() || undefined,
          amount: parsedAmount,
          schedule_type: scheduleType,
          idempotency_key: generateIdempotencyKey("po"),
          pin,
        }),
      });

      const json = (await res.json()) as { message?: string; data?: Payout };
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: json.message || json.data?.failure_reason || "Pencairan gagal diproses.",
        });
        await onRefresh();
        return;
      }

      const statusText =
        json.data?.status === "settled"
          ? `Berhasil dicairkan (${json.data.provider_ref || "-"})`
          : json.data?.status === "processing"
          ? `Sedang diproses (${json.data.provider_ref || "menunggu webhook"})`
          : `Pencairan gagal: ${json.data?.failure_reason || "-"}`;

      setFeedback({ type: "success", text: statusText });
      setAmountInput("");
      setPin("");
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Terjadi kesalahan jaringan.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Payout Form */}
      <div className="lg:col-span-5 aurora-card rounded-2xl p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Pencairan Otomatis
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Biaya transfer tetap <strong className="text-slate-700 dark:text-slate-200">Rp1.500</strong> per transaksi.
            </p>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
              providerMode === "mock"
                ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            }`}
          >
            {providerMode === "mock"
              ? "SANDBOX / MOCK"
              : providerName === "xendit"
              ? "LIVE • XENDIT"
              : "LIVE PAYOUT"}
          </span>
        </div>

        {providerMode === "mock" && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Mode <strong>Mock / Sandbox</strong> aktif — tidak mengirim uang sungguhan ke bank/DANA.
              Akhiri nomor dengan <code>0000</code> untuk uji skenario gagal &amp; rollback saldo.
            </span>
          </div>
        )}

        {!hasPin && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-800 dark:text-indigo-200">
            <span className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              PIN AuroraPay 6 digit belum dibuat.
            </span>
            <button
              type="button"
              onClick={onGoToSecurity}
              className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              Atur PIN
            </button>
          </div>
        )}

        {feedback && (
          <div
            className={`mt-4 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
              feedback.type === "success"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* 1. Waktu Eksekusi */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              1. Waktu Eksekusi
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(["realtime", "scheduled"] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setScheduleType(opt)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    scheduleType === opt
                      ? "border-cyan-500/60 bg-cyan-500/15 text-cyan-800 dark:text-cyan-200"
                      : "border-slate-200 bg-white/60 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400"
                  }`}
                >
                  {opt === "realtime" ? "Real Time" : "Scheduled"}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Kanal Tujuan */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              2. Kanal Tujuan
            </label>
            <div className="grid grid-cols-2 gap-2 mb-2">
              <button
                type="button"
                onClick={() => handleChannelChange("ewallet")}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  channelType === "ewallet"
                    ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
                    : "border-slate-200 bg-white/60 text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400"
                }`}
              >
                E-Wallet
              </button>
              <button
                type="button"
                onClick={() => handleChannelChange("mbanking")}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  channelType === "mbanking"
                    ? "border-indigo-500/60 bg-indigo-500/15 text-indigo-800 dark:text-indigo-200"
                    : "border-slate-200 bg-white/60 text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400"
                }`}
              >
                M-Banking
              </button>
            </div>
            <select
              value={providerCode}
              onChange={(e) => setProviderCode(e.target.value)}
              className="w-full rounded-xl border border-slate-300/80 bg-white/80 px-3 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20 dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
            >
              {providers.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Nomor E-Wallet / Rekening */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              3. Nomor {channelType === "ewallet" ? "E-Wallet" : "Rekening M-Banking"}
            </label>
            <input
              type="text"
              required
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder={channelType === "ewallet" ? "081234567890" : "1234567890"}
              className="w-full rounded-xl border border-slate-300/80 bg-white/80 px-3 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20 dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
            />
          </div>

          {/* 3b. Nama Pemilik Rekening / E-Wallet (Disarankan untuk Xendit Live) */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Nama Pemilik Akun {providerMode === "live_payout" ? "(Wajib/Disarankan)" : "(Opsional)"}
            </label>
            <input
              type="text"
              required={providerMode === "live_payout"}
              value={accountHolderName}
              onChange={(e) => setAccountHolderName(e.target.value)}
              placeholder="Contoh: Budi Santoso"
              className="w-full rounded-xl border border-slate-300/80 bg-white/80 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20 dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
            />
          </div>

          {/* 4. Nominal Pencairan */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <label className="font-semibold text-slate-700 dark:text-slate-300">
                4. Nominal Pencairan (IDR)
              </label>
              <span className="text-slate-500 dark:text-slate-400">
                Tersedia: <strong>{formatRupiah(wallet.available_balance)}</strong>
              </span>
            </div>
            <input
              type="text"
              inputMode="numeric"
              required
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="Contoh: 50000"
              className="w-full rounded-xl border border-slate-300/80 bg-white/80 px-3 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20 dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
            />
            {parsedAmount > 0 && (
              <div className="mt-2 flex items-center justify-between rounded-lg bg-slate-100/80 px-3 py-2 text-xs dark:bg-slate-800/60">
                <span className="text-slate-600 dark:text-slate-300">
                  Total terpotong (nominal + Rp1.500)
                </span>
                <span
                  className={`font-mono font-bold ${
                    insufficient ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-white"
                  }`}
                >
                  {formatRupiah(totalDebit)}
                </span>
              </div>
            )}
          </div>

          {/* 5. PIN AuroraPay */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <KeyRound className="h-3.5 w-3.5 text-violet-500" />
              5. PIN AuroraPay (6 Digit)
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              required
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="••••••"
              className="w-full rounded-xl border border-slate-300/80 bg-white/80 px-3 py-2.5 text-center text-lg font-mono tracking-[0.45em] text-slate-900 placeholder:text-slate-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
            />
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Gunakan PIN khusus AuroraPay. Jangan masukkan PIN e-wallet atau m-banking Anda.
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting || insufficient}
            className="aurora-btn flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowUpRight className="h-4 w-4" />
            )}
            Cairkan Dana Sekarang
          </button>
        </form>
      </div>

      {/* Payout History with 2-Layer Status */}
      <div className="lg:col-span-7 aurora-card rounded-2xl p-6">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Riwayat Pencairan (Status 2 Lapis)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Lapis 1: Permintaan Sistem • Lapis 2: Status Transfer Tujuan &amp; Referensi Provider
            </p>
          </div>
        </div>

        {payouts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300/80 p-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
            Belum ada riwayat pencairan.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="pb-2.5 font-semibold">Tujuan</th>
                  <th className="pb-2.5 font-semibold">Nominal / Biaya</th>
                  <th className="pb-2.5 font-semibold">Lapis 1: Sistem</th>
                  <th className="pb-2.5 font-semibold">Lapis 2: Transfer</th>
                  <th className="pb-2.5 font-semibold">Waktu (WIB)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
                {payouts.map((po) => (
                  <tr key={po.id} className="align-top">
                    <td className="py-3 pr-3">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {po.provider_code}
                        <span className="ml-1.5 rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {po.provider_mode}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {maskAccountNumber(po.account_number)}
                      </div>
                    </td>
                    <td className="py-3 pr-3 font-mono">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {formatRupiah(po.amount)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Biaya {formatRupiah(po.transfer_fee)}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/10 px-2 py-0.5 text-[11px] font-medium text-cyan-700 dark:text-cyan-300">
                        {po.schedule_type === "realtime" ? "Real Time" : "Scheduled"}
                      </span>
                      <div className="mt-1 text-[10px] text-slate-500">Saldo Terverifikasi</div>
                    </td>
                    <td className="py-3 pr-3">
                      {po.status === "settled" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> settled
                        </span>
                      )}
                      {po.status === "processing" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                          <Clock className="h-3 w-3" /> processing
                        </span>
                      )}
                      {po.status === "failed" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                          <XCircle className="h-3 w-3" /> failed
                        </span>
                      )}
                      <div className="mt-1 font-mono text-[10px] text-slate-500 break-all">
                        Ref: {po.provider_ref || "-"}
                      </div>
                      {po.failure_reason && (
                        <div className="mt-0.5 text-[10px] text-rose-600 dark:text-rose-400">
                          {po.failure_reason}
                        </div>
                      )}
                    </td>
                    <td className="py-3 whitespace-nowrap text-[11px] text-slate-500">
                      {formatDateTimeWib(po.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
