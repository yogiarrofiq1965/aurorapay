# AuroraPay — Payment Gateway Full-Stack

Payment gateway modern berbasis **Next.js (App Router, TypeScript, Tailwind CSS)**, **Supabase** (Auth, PostgreSQL, RLS, Storage, Realtime), dan siap di-deploy ke **Vercel**.

## Fitur Utama
- **Tema Aurora Gradient** dengan dukungan **Dark / Light / System** (`next-themes` + sinkronisasi ke `profiles.theme_pref`).
- **Auth Tanpa KYC:** Google OAuth & Email/Password (dengan toggle Show/Hide Password).
- **Real-Time Dashboard:** Supabase Realtime pada `wallets`, `transactions`, dan `payouts`.
- **Zona Waktu WIB (`Asia/Jakarta`):** Semua timestamp, jadwal settlement, dan audit log.
- **QRIS Merchant Kustom & Mode Passthrough:**
  - `platform`: dana masuk `pending_balance` → settlement WIB (potongan biaya admin 1,5% tersimpan rahasia di `platform_revenue_ledger`) → `available_balance`.
  - `passthrough`: unggah gambar QRIS pribadi (DANA Bisnis / GoPay Merchant) ke Supabase Storage `qris-uploads`; dana langsung masuk ke merchant user dan tidak mengendap di saldo internal.
- **Pencairan (Disbursement) Otomatis:**
  - Biaya transfer tetap **Rp1.500** per payout.
  - Verifikasi **PIN 6 digit AuroraPay** (hash `bcrypt` via `pgcrypto`, kunci 15 menit setelah 5x salah).
  - Adapter terpisah: `mock` (sandbox) dan `live_payout` (mitra disbursement berizin).
  - Status 2 lapis: permintaan sistem + status transfer tujuan (`processing` / `settled` / `failed` + `provider_ref`).

## Setup Cepat

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Konfigurasi environment:**
   Salin `.env.example` menjadi `.env.local` dan isi semua nilai.

3. **Jalankan SQL Migrations di Supabase SQL Editor (berurutan):**
   - `supabase/migrations/001_init.sql`
   - `supabase/migrations/002_payout_rpc.sql`
   - `supabase/migrations/003_settlement_wib.sql`
   - `supabase/migrations/004_payments_rpc.sql`

4. **Aktifkan Google OAuth (opsional):**
   Di Supabase Dashboard → Authentication → Providers → Google, lalu daftarkan callback URL:
   `https://<domain-anda>/auth/callback`

5. **Jalankan development server:**
   ```bash
   npm run dev
   ```

## Verifikasi Build
```bash
npm run lint
npx tsc --noEmit
npm run build
```

## Deploy ke Vercel
- Hubungkan repository ke Vercel.
- Tambahkan seluruh environment variable dari `.env.example`.
- File `vercel.json` otomatis mendaftarkan cron job `/api/cron/settlement` setiap 15 menit (dilindungi `CRON_SECRET`).
