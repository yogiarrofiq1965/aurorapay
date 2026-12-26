import Link from "next/link";
import {
  ArrowRight,
  Clock3,
  QrCode,
  ShieldCheck,
  Sparkles,
  Wallet,
  Zap,
} from "lucide-react";
import { AuroraLogo } from "@/components/aurora-logo";
import { ThemeToggle } from "@/components/theme-toggle";

export default function HomePage() {
  const highlights = [
    {
      icon: Zap,
      title: "Langsung Aktif Tanpa KYC",
      desc: "Daftar dengan Google atau email, langsung masuk dashboard dan siap menerima pembayaran.",
      accent: "from-cyan-500/20 to-emerald-500/20 text-cyan-600 dark:text-cyan-300",
    },
    {
      icon: QrCode,
      title: "QRIS Platform & Passthrough",
      desc: "Pakai nama merchant kustom atau upload QRIS DANA Bisnis/GoPay Anda agar dana langsung masuk.",
      accent: "from-emerald-500/20 to-teal-500/20 text-emerald-600 dark:text-emerald-300",
    },
    {
      icon: Wallet,
      title: "Pencairan Real-Time Rp1.500",
      desc: "Tarik ke E-Wallet (DANA, OVO, GoPay, ShopeePay, LinkAja) atau M-Banking dengan biaya tetap Rp1.500.",
      accent: "from-indigo-500/20 to-violet-500/20 text-indigo-600 dark:text-indigo-300",
    },
    {
      icon: ShieldCheck,
      title: "PIN 6 Digit & Audit Trail",
      desc: "PIN khusus AuroraPay di-hash bcrypt, terkunci 15 menit setelah 5x salah, dan terpisah dari PIN bank Anda.",
      accent: "from-violet-500/20 to-fuchsia-500/20 text-violet-600 dark:text-violet-300",
    },
  ];

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/70 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/60">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="hover:opacity-90 transition">
            <AuroraLogo />
          </Link>
          <div className="flex items-center gap-3">
            <ThemeToggle compact />
            <Link
              href="/login"
              className="rounded-full px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/60 dark:text-slate-200 dark:hover:bg-slate-800/70 transition"
            >
              Masuk
            </Link>
            <Link
              href="/dashboard"
              className="aurora-btn inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold text-white"
            >
              Dashboard
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-16 sm:py-24">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/25 bg-cyan-500/10 px-3.5 py-1 text-xs font-semibold text-cyan-700 dark:text-cyan-300 mb-6">
            <Sparkles className="h-3.5 w-3.5" />
            Payment Gateway Ringkas • Zona Waktu WIB
          </div>
          <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight leading-[1.08] text-slate-900 dark:text-white">
            Terima & cairkan dana{" "}
            <span className="aurora-gradient-text">lebih simpel</span> dari Xendit.
          </h1>
          <p className="mt-6 text-lg leading-relaxed text-slate-600 dark:text-slate-300">
            AuroraPay menggabungkan QRIS fleksibel, pemantauan saldo real-time via Supabase,
            settlement otomatis WIB, dan pencairan atomik ke e-wallet maupun m-banking dengan biaya
            transfer tetap <strong>Rp1.500</strong>.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-4">
            <Link
              href="/login?mode=signup"
              className="aurora-btn inline-flex items-center gap-2 rounded-xl px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20"
            >
              Mulai Gratis — Tanpa KYC
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300/80 bg-white/80 px-6 py-3.5 text-sm font-semibold text-slate-800 hover:bg-white dark:border-slate-700/80 dark:bg-slate-900/70 dark:text-slate-100 dark:hover:bg-slate-900 transition"
            >
              <Clock3 className="h-4 w-4 text-emerald-500" />
              Buka Console Merchant
            </Link>
          </div>
        </div>

        <section className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="aurora-card rounded-2xl p-5 transition hover:-translate-y-0.5 hover:shadow-xl hover:shadow-indigo-500/5"
              >
                <div
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${item.accent} mb-4`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">{item.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  {item.desc}
                </p>
              </div>
            );
          })}
        </section>

        <section className="mt-14 aurora-border rounded-3xl p-6 sm:p-8">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                Siap diintegrasikan lewat REST API & Webhook
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                Semua endpoint dilindungi API Key ter-hash SHA-256 + pepper, Idempotency-Key unik,
                dan verifikasi HMAC SHA-256.
              </p>
            </div>
            <pre className="overflow-x-auto rounded-2xl bg-slate-950 px-4 py-3.5 text-xs font-mono text-cyan-200 border border-slate-800">
{`POST /api/v1/payments
Authorization: Bearer ap_live_xxx
Idempotency-Key: inv-2026-0001

{ "external_id": "INV-001", "amount": 50000 }`}
            </pre>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200/70 py-6 text-center text-xs text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
        AuroraPay • Payment Gateway Next.js + Supabase + Vercel • Waktu ditampilkan dalam WIB (Asia/Jakarta)
      </footer>
    </div>
  );
}
