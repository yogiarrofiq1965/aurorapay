"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  PlusCircle,
  QrCode,
  Radio,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  Wallet as WalletIcon,
} from "lucide-react";
import { AuroraLogo } from "@/components/aurora-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { PayoutSection } from "@/components/payout-section";
import { QrisSection } from "@/components/qris-section";
import { SecuritySection } from "@/components/security-section";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { formatDateTimeWib, formatRupiah, formatTimeWib } from "@/lib/format";
import type {
  ApiKeyItem,
  AuditLogItem,
  Payout,
  PayoutProviderMode,
  Profile,
  QrisMode,
  ThemePref,
  Transaction,
  Wallet,
} from "@/types";

type DashboardTab = "overview" | "transactions" | "payouts" | "qris" | "security";

const EMPTY_WALLET: Wallet = {
  user_id: "",
  pending_balance: 0,
  available_balance: 0,
  locked_balance: 0,
  updated_at: new Date().toISOString(),
};

export default function DashboardPage() {
  const router = useRouter();
  const { setTheme } = useTheme();
  const [supabase] = useState(() => createClient());

  const [tab, setTab] = useState<DashboardTab>("overview");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [accessToken, setAccessToken] = useState<string>("");
  const [userId, setUserId] = useState<string>("");
  const [realtimeLive, setRealtimeLive] = useState(false);
  const [wibClock, setWibClock] = useState<string>("");

  const [profile, setProfile] = useState<Profile | null>(null);
  const [hasPin, setHasPin] = useState(false);
  const [pinLockedUntil, setPinLockedUntil] = useState<string | null>(null);
  const [providerMode, setProviderMode] = useState<PayoutProviderMode>("mock");
  const [providerName, setProviderName] = useState<"mock" | "xendit" | "generic">("mock");
  const [wallet, setWallet] = useState<Wallet>(EMPTY_WALLET);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  // Payment link creator state (works in both mock and live_payout modes)
  const [simAmount, setSimAmount] = useState("50000");
  const [simMode, setSimMode] = useState<QrisMode>("platform");
  const [simBusy, setSimBusy] = useState(false);
  const [simMessage, setSimMessage] = useState<string | null>(null);
  const [lastCheckoutUrl, setLastCheckoutUrl] = useState<string | null>(null);

  // Live WIB Clock
  useEffect(() => {
    const tick = () => setWibClock(formatTimeWib(new Date()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  const loadData = useCallback(
    async (token: string, uid: string, applyThemePref = false) => {
      try {
        const [profileRes, walletRes, txRes, payoutRes, apiKeysRes, auditRes] =
          await Promise.all([
            fetch("/api/settings/profile", {
              headers: { Authorization: `Bearer ${token}` },
            }),
            supabase.from("wallets").select("*").eq("user_id", uid).maybeSingle(),
            supabase
              .from("transactions")
              .select(
                "id, user_id, external_id, amount, method, qris_mode, status, metadata, settle_after, settled_at, settled_at_wib, created_at"
              )
              .eq("user_id", uid)
              .order("created_at", { ascending: false })
              .limit(50),
            supabase
              .from("payouts")
              .select("*")
              .eq("user_id", uid)
              .order("created_at", { ascending: false })
              .limit(50),
            fetch("/api/api-keys", {
              headers: { Authorization: `Bearer ${token}` },
            }),
            supabase
              .from("audit_logs")
              .select("id, user_id, action, payload, created_at")
              .eq("user_id", uid)
              .order("created_at", { ascending: false })
              .limit(30),
          ]);

        if (profileRes.ok) {
          const pJson = (await profileRes.json()) as {
            data: Profile & {
              has_pin: boolean;
              pin_locked_until: string | null;
              payout_provider_mode: PayoutProviderMode;
              payout_provider_name?: "mock" | "xendit" | "generic";
            };
          };
          setProfile(pJson.data);
          setHasPin(Boolean(pJson.data.has_pin));
          setPinLockedUntil(pJson.data.pin_locked_until ?? null);
          setProviderMode(pJson.data.payout_provider_mode || "mock");
          setProviderName(pJson.data.payout_provider_name || "mock");
          if (applyThemePref && pJson.data.theme_pref) {
            setTheme(pJson.data.theme_pref);
          }
        }

        if (walletRes.data) {
          setWallet(walletRes.data as Wallet);
        } else {
          setWallet({ ...EMPTY_WALLET, user_id: uid });
        }

        if (txRes.data) setTransactions(txRes.data as Transaction[]);
        if (payoutRes.data) setPayouts(payoutRes.data as Payout[]);
        if (auditRes.data) setAuditLogs(auditRes.data as AuditLogItem[]);

        if (apiKeysRes.ok) {
          const kJson = (await apiKeysRes.json()) as { data: ApiKeyItem[] };
          setApiKeys(kJson.data || []);
        }
      } catch {
        // Keep previous state on transient network errors
      }
    },
    [setTheme, supabase]
  );

  // Initialize Auth Session
  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setLoading(false);
      return;
    }

    let active = true;
    const init = async () => {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      if (!data.session) {
        router.replace("/login");
        return;
      }
      const token = data.session.access_token;
      const uid = data.session.user.id;
      setAccessToken(token);
      setUserId(uid);
      await loadData(token, uid, true);
      if (active) setLoading(false);
    };

    void init();

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        router.replace("/login");
      } else {
        setAccessToken(session.access_token);
        setUserId(session.user.id);
      }
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, [loadData, router, supabase]);

  // Supabase Realtime Subscriptions (wallets, transactions, payouts)
  useEffect(() => {
    if (!userId || !isSupabaseConfigured()) return;

    const channel = supabase
      .channel(`aurorapay-dashboard-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "wallets",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (payload.new) {
            setWallet(payload.new as Wallet);
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "transactions",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const updated = payload.new as Transaction | undefined;
          if (!updated?.id) return;
          setTransactions((prev) => {
            const exists = prev.some((t) => t.id === updated.id);
            if (exists) {
              return prev.map((t) => (t.id === updated.id ? updated : t));
            }
            return [updated, ...prev].slice(0, 50);
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "payouts",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const updated = payload.new as Payout | undefined;
          if (!updated?.id) return;
          setPayouts((prev) => {
            const exists = prev.some((p) => p.id === updated.id);
            if (exists) {
              return prev.map((p) => (p.id === updated.id ? updated : p));
            }
            return [updated, ...prev].slice(0, 50);
          });
        }
      )
      .subscribe((status) => {
        setRealtimeLive(status === "SUBSCRIBED");
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, userId]);

  const handleRefresh = useCallback(async () => {
    if (!accessToken || !userId) return;
    setRefreshing(true);
    await loadData(accessToken, userId, false);
    setRefreshing(false);
  }, [accessToken, loadData, userId]);

  const handleThemeSync = useCallback(
    async (nextTheme: ThemePref) => {
      if (!accessToken) return;
      await fetch("/api/settings/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ theme_pref: nextTheme }),
      });
    },
    [accessToken]
  );

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.replace("/login");
  };

  const handleCreatePaymentLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setSimBusy(true);
    setSimMessage(null);
    setLastCheckoutUrl(null);
    try {
      const amount = Number(simAmount.replace(/[^\d]/g, "")) || 0;
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          external_id: `INV-${Date.now()}`,
          amount,
          qris_mode: simMode,
        }),
      });
      const json = (await res.json()) as { message?: string; checkout_url?: string };
      if (!res.ok) {
        setSimMessage(json.message || "Gagal membuat tagihan QRIS.");
        return;
      }
      setLastCheckoutUrl(json.checkout_url || null);
      setSimMessage("Tagihan QRIS berhasil dibuat! Link pembayaran siap dibagikan.");
      await handleRefresh();
    } finally {
      setSimBusy(false);
    }
  };

  const handleSimulatePay = async (txId: string, settleNow: boolean) => {
    if (!accessToken) return;
    setSimBusy(true);
    setSimMessage(null);
    try {
      const res = await fetch("/api/payments/sandbox", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ transaction_id: txId, settle_now: settleNow }),
      });
      if (res.ok) {
        setSimMessage(
          settleNow
            ? "Transaksi dibayar & langsung disettlement WIB."
            : "Transaksi ditandai paid (menunggu jadwal settlement WIB)."
        );
        await handleRefresh();
      }
    } finally {
      setSimBusy(false);
    }
  };

  if (!isSupabaseConfigured()) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-lg aurora-border rounded-3xl p-8 text-center">
          <AuroraLogo size="lg" />
          <h1 className="mt-5 text-xl font-bold text-slate-900 dark:text-white">
            Konfigurasi Supabase Diperlukan
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Salin <code>.env.example</code> menjadi <code>.env.local</code>, isi URL &amp; key
            project Supabase Anda, lalu jalankan migrasi SQL di folder{" "}
            <code>supabase/migrations/</code>.
          </p>
          <Link
            href="/"
            className="aurora-btn mt-6 inline-flex items-center rounded-xl px-5 py-2.5 text-sm font-semibold text-white"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3">
        <Loader2 className="h-7 w-7 animate-spin text-cyan-500" />
        <p className="text-sm text-slate-500 dark:text-slate-400">Memuat dashboard AuroraPay...</p>
      </div>
    );
  }

  const navItems: { id: DashboardTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: "overview", label: "Ringkasan", icon: LayoutDashboard },
    { id: "transactions", label: "Transaksi", icon: ReceiptText },
    { id: "payouts", label: "Pencairan", icon: ArrowUpRight },
    { id: "qris", label: "QRIS Merchant", icon: QrCode },
    { id: "security", label: "Keamanan & API", icon: ShieldCheck },
  ];

  const txStatusBadge = (status: Transaction["status"]) => {
    switch (status) {
      case "settled":
        return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
      case "paid":
        return "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300";
      case "pending":
        return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
      default:
        return "bg-rose-500/15 text-rose-700 dark:text-rose-300";
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/75 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/70">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-4">
            <Link href="/dashboard">
              <AuroraLogo size="sm" />
            </Link>
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
                realtimeLive
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-slate-300/70 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
              }`}
            >
              <Radio className={`h-3 w-3 ${realtimeLive ? "animate-pulse" : ""}`} />
              {realtimeLive ? "Realtime" : "Connecting"}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-slate-100/90 px-3 py-1 text-xs font-mono text-slate-600 dark:bg-slate-800/80 dark:text-slate-300">
              <Clock className="h-3.5 w-3.5 text-cyan-500" />
              {wibClock || "--:--:-- WIB"}
            </span>
            <ThemeToggle onSelect={handleThemeSync} compact />
            <button
              type="button"
              onClick={handleRefresh}
              title="Muat ulang data"
              className="rounded-full border border-slate-200/80 bg-white/70 p-2 text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:text-white transition"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              title="Keluar"
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/70 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-rose-500/10 hover:text-rose-600 hover:border-rose-500/30 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200 transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 py-7 space-y-6">
        {/* Welcome Banner */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
              Merchant Dashboard • {profile?.qris_merchant_name || "AuroraPay"}
            </p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Halo, {profile?.full_name || profile?.email?.split("@")[0] || "Merchant"}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold border ${
                providerMode === "mock"
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              }`}
            >
              Mode Payout: {providerMode === "mock" ? "Sandbox (Mock)" : "Live Payout"}
            </span>
          </div>
        </div>

        {/* Navigation Pills */}
        <nav className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                  active
                    ? "aurora-btn text-white shadow-md shadow-indigo-500/20"
                    : "aurora-card text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Wallet Summary Cards (Always visible on Overview, compact elsewhere) */}
        {tab === "overview" && (
          <>
            <section className="grid gap-5 md:grid-cols-3">
              <div className="aurora-border rounded-2xl p-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                    Saldo Tersedia
                  </span>
                  <div className="rounded-xl bg-emerald-500/15 p-2 text-emerald-600 dark:text-emerald-300">
                    <WalletIcon className="h-4 w-4" />
                  </div>
                </div>
                <div className="mt-3 text-3xl font-extrabold font-mono tracking-tight text-slate-900 dark:text-white">
                  {formatRupiah(wallet.available_balance)}
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  Siap dicairkan ke e-wallet / m-banking (biaya Rp1.500).
                </p>
              </div>

              <div className="aurora-card rounded-2xl p-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-cyan-600 dark:text-cyan-400">
                    Saldo Pending Settlement
                  </span>
                  <div className="rounded-xl bg-cyan-500/15 p-2 text-cyan-600 dark:text-cyan-300">
                    <Clock className="h-4 w-4" />
                  </div>
                </div>
                <div className="mt-3 text-3xl font-extrabold font-mono tracking-tight text-slate-900 dark:text-white">
                  {formatRupiah(wallet.pending_balance)}
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  Dana masuk mode platform yang menunggu jadwal settlement WIB.
                </p>
              </div>

              <div className="aurora-card rounded-2xl p-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-violet-600 dark:text-violet-400">
                    Saldo Terkunci (Payout)
                  </span>
                  <div className="rounded-xl bg-violet-500/15 p-2 text-violet-600 dark:text-violet-300">
                    <Lock className="h-4 w-4" />
                  </div>
                </div>
                <div className="mt-3 text-3xl font-extrabold font-mono tracking-tight text-slate-900 dark:text-white">
                  {formatRupiah(wallet.locked_balance)}
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  Dana yang sedang dalam proses pencairan ke tujuan.
                </p>
              </div>
            </section>

            {/* Quick Lists */}
            <section className="grid gap-6 lg:grid-cols-2">
              <div className="aurora-card rounded-2xl p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Transaksi Terbaru
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab("transactions")}
                    className="text-xs font-semibold text-cyan-600 hover:underline dark:text-cyan-400"
                  >
                    Lihat semua
                  </button>
                </div>
                {transactions.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    Belum ada transaksi masuk.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200/60 dark:divide-slate-800/70">
                    {transactions.slice(0, 5).map((tx) => (
                      <div key={tx.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                            {tx.external_id}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {tx.qris_mode === "passthrough" ? "QRIS Passthrough" : "QRIS Platform"} •{" "}
                            {formatDateTimeWib(tx.created_at)}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono font-bold text-slate-900 dark:text-white">
                            {formatRupiah(tx.amount)}
                          </div>
                          <span
                            className={`inline-block mt-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ${txStatusBadge(
                              tx.status
                            )}`}
                          >
                            {tx.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="aurora-card rounded-2xl p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Pencairan Terbaru
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab("payouts")}
                    className="text-xs font-semibold text-cyan-600 hover:underline dark:text-cyan-400"
                  >
                    Cairkan dana
                  </button>
                </div>
                {payouts.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    Belum ada riwayat pencairan.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200/60 dark:divide-slate-800/70">
                    {payouts.slice(0, 5).map((po) => (
                      <div key={po.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {po.provider_code} • {po.provider_mode}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {po.provider_ref || "Menunggu ref"}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono font-bold text-slate-900 dark:text-white">
                            {formatRupiah(po.amount)}
                          </div>
                          <span
                            className={`inline-block mt-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              po.status === "settled"
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : po.status === "processing"
                                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                            }`}
                          >
                            {po.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </>
        )}

        {/* Transactions Tab */}
        {tab === "transactions" && (
          <div className="space-y-6">
            <div className="aurora-card rounded-2xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <PlusCircle className="h-4 w-4 text-cyan-500" />
                    Buat Link Tagihan QRIS
                  </h2>
                  <p className="text-xs text-slate-500">
                    Mode <code>platform</code> masuk <code>pending_balance</code>, sedangkan{" "}
                    <code>passthrough</code> langsung menuju QRIS merchant Anda.
                  </p>
                </div>
              </div>
              <form onSubmit={handleCreatePaymentLink} className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Nominal (IDR)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={simAmount}
                    onChange={(e) => setSimAmount(e.target.value.replace(/[^\d]/g, ""))}
                    className="w-40 rounded-xl border border-slate-300/80 bg-white/80 px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Mode QRIS
                  </label>
                  <select
                    value={simMode}
                    onChange={(e) => setSimMode(e.target.value as QrisMode)}
                    className="rounded-xl border border-slate-300/80 bg-white/80 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
                  >
                    <option value="platform">Platform (masuk saldo)</option>
                    <option value="passthrough">Passthrough (langsung merchant)</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={simBusy}
                  className="aurora-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
                >
                  {simBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Buat Tagihan QRIS
                </button>
              </form>
              {simMessage && (
                <div className="mt-3 space-y-2">
                  <p className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {simMessage}
                  </p>
                  {lastCheckoutUrl && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs">
                      <code className="truncate font-mono text-cyan-800 dark:text-cyan-200 flex-1">
                        {lastCheckoutUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => void navigator.clipboard.writeText(lastCheckoutUrl)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white dark:bg-white dark:text-slate-900"
                      >
                        <Copy className="h-3 w-3" /> Salin
                      </button>
                      <Link
                        href={lastCheckoutUrl}
                        target="_blank"
                        className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-cyan-500"
                      >
                        <ExternalLink className="h-3 w-3" /> Buka
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="aurora-card rounded-2xl p-6">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-4">
                Daftar Transaksi Real-Time (WIB)
              </h2>
              {transactions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300/80 p-10 text-center text-sm text-slate-500 dark:border-slate-700">
                  Belum ada transaksi.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <th className="pb-2.5 font-semibold">External ID</th>
                        <th className="pb-2.5 font-semibold">Nominal</th>
                        <th className="pb-2.5 font-semibold">Mode QRIS</th>
                        <th className="pb-2.5 font-semibold">Status</th>
                        <th className="pb-2.5 font-semibold">Waktu / Settlement (WIB)</th>
                        <th className="pb-2.5 font-semibold text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
                      {transactions.map((tx) => (
                        <tr key={tx.id}>
                          <td className="py-3 pr-3 font-mono font-semibold text-slate-900 dark:text-white">
                            {tx.external_id}
                          </td>
                          <td className="py-3 pr-3 font-mono font-bold text-slate-900 dark:text-white">
                            {formatRupiah(tx.amount)}
                          </td>
                          <td className="py-3 pr-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                tx.qris_mode === "passthrough"
                                  ? "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                                  : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              }`}
                            >
                              {tx.qris_mode}
                            </span>
                          </td>
                          <td className="py-3 pr-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${txStatusBadge(
                                tx.status
                              )}`}
                            >
                              {tx.status}
                            </span>
                          </td>
                          <td className="py-3 pr-3 text-[11px] text-slate-500 whitespace-nowrap">
                            <div>Dibuat: {formatDateTimeWib(tx.created_at)}</div>
                            {tx.settled_at_wib && (
                              <div className="text-emerald-600 dark:text-emerald-400">
                                Settled: {tx.settled_at_wib}
                              </div>
                            )}
                          </td>
                          <td className="py-3 text-right whitespace-nowrap space-x-1.5">
                            <Link
                              href={`/pay/${tx.id}`}
                              target="_blank"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300/80 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <ExternalLink className="h-3 w-3" /> Link Bayar
                            </Link>
                            {providerMode === "mock" && tx.status === "pending" && (
                              <>
                                <button
                                  type="button"
                                  disabled={simBusy}
                                  onClick={() => handleSimulatePay(tx.id, false)}
                                  className="rounded-lg bg-cyan-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-cyan-500"
                                >
                                  Simulasi Paid
                                </button>
                                <button
                                  type="button"
                                  disabled={simBusy}
                                  onClick={() => handleSimulatePay(tx.id, true)}
                                  className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                                >
                                  Paid + Settle
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Payouts Tab */}
        {tab === "payouts" && (
          <PayoutSection
            accessToken={accessToken}
            wallet={wallet}
            payouts={payouts}
            hasPin={hasPin}
            providerMode={providerMode}
            providerName={providerName}
            onGoToSecurity={() => setTab("security")}
            onRefresh={handleRefresh}
          />
        )}

        {/* QRIS Merchant Tab */}
        {tab === "qris" && profile && (
          <QrisSection accessToken={accessToken} profile={profile} onRefresh={handleRefresh} />
        )}

        {/* Security & API Keys Tab */}
        {tab === "security" && (
          <SecuritySection
            accessToken={accessToken}
            hasPin={hasPin}
            pinLockedUntil={pinLockedUntil}
            apiKeys={apiKeys}
            auditLogs={auditLogs}
            onThemeSync={handleThemeSync}
            onRefresh={handleRefresh}
          />
        )}
      </main>
    </div>
  );
}
