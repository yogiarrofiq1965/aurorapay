-- ============================================================
-- AuroraPay Migration 001: Core Schema, RLS, Storage & Triggers
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text,
  theme_pref text NOT NULL DEFAULT 'system' CHECK (theme_pref IN ('light', 'dark', 'system')),
  qris_merchant_name text NOT NULL DEFAULT 'AuroraPay Merchant',
  qris_image_path text,
  pin_hash text,
  pin_attempts integer NOT NULL DEFAULT 0,
  pin_locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Wallets
CREATE TABLE IF NOT EXISTS public.wallets (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  pending_balance bigint NOT NULL DEFAULT 0 CHECK (pending_balance >= 0),
  available_balance bigint NOT NULL DEFAULT 0 CHECK (available_balance >= 0),
  locked_balance bigint NOT NULL DEFAULT 0 CHECK (locked_balance >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. API Keys
CREATE TABLE IF NOT EXISTS public.api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  key_prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON public.api_keys(user_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_active_hash ON public.api_keys(key_hash) WHERE is_active = true;

-- 4. Transactions
CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  external_id text NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  method text NOT NULL DEFAULT 'qris',
  qris_mode text NOT NULL DEFAULT 'platform' CHECK (qris_mode IN ('platform', 'passthrough')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'settled', 'expired', 'failed')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  settle_after timestamptz,
  settled_at timestamptz,
  settled_at_wib text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, external_id)
);
CREATE INDEX IF NOT EXISTS idx_transactions_user_created ON public.transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_due_settlement ON public.transactions(status, settle_after) WHERE status = 'paid' AND settled_at IS NULL;

-- 5. Payouts
CREATE TABLE IF NOT EXISTS public.payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel_type text NOT NULL CHECK (channel_type IN ('ewallet', 'mbanking')),
  provider_code text NOT NULL,
  account_number text NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  transfer_fee bigint NOT NULL DEFAULT 1500 CHECK (transfer_fee >= 0),
  schedule_type text NOT NULL DEFAULT 'realtime' CHECK (schedule_type IN ('realtime', 'scheduled')),
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'settled', 'failed')),
  provider_mode text NOT NULL DEFAULT 'mock' CHECK (provider_mode IN ('mock', 'live_payout')),
  provider_ref text,
  failure_reason text,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payouts_user_created ON public.payouts(user_id, created_at DESC);

-- 6. Payment Webhook Events (Deduplication)
CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  event_id text PRIMARY KEY,
  transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  status text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Payout Webhook Events (Deduplication)
CREATE TABLE IF NOT EXISTS public.payout_webhook_events (
  event_id text PRIMARY KEY,
  payout_id uuid REFERENCES public.payouts(id) ON DELETE SET NULL,
  status text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

-- 8. Platform Revenue Ledger (STRICTLY HIDDEN from anon/authenticated)
CREATE TABLE IF NOT EXISTS public.platform_revenue_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL UNIQUE REFERENCES public.transactions(id) ON DELETE CASCADE,
  gross_amount bigint NOT NULL,
  fee_rate numeric(6,4) NOT NULL DEFAULT 0.0150,
  platform_fee bigint NOT NULL,
  net_settled_amount bigint NOT NULL,
  settled_at_utc timestamptz NOT NULL DEFAULT now(),
  settled_at_wib text NOT NULL
);

-- 9. Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user_created ON public.audit_logs(user_id, created_at DESC);

-- ============================================================
-- Row Level Security (RLS)
-- ============================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_revenue_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles: users can read and update their own safe fields (PIN changes go via service_role API)
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Revoke direct client exposure of sensitive PIN columns
REVOKE SELECT (pin_hash, pin_attempts, pin_locked_until) ON public.profiles FROM anon, authenticated;
REVOKE UPDATE (pin_hash, pin_attempts, pin_locked_until) ON public.profiles FROM anon, authenticated;

-- Wallets: read-only for owner (mutations strictly via SECURITY DEFINER RPC)
DROP POLICY IF EXISTS "wallets_select_own" ON public.wallets;
CREATE POLICY "wallets_select_own"
  ON public.wallets FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- API Keys: owner can read their own metadata (never expose key_hash to client)
DROP POLICY IF EXISTS "api_keys_select_own" ON public.api_keys;
CREATE POLICY "api_keys_select_own"
  ON public.api_keys FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE SELECT (key_hash) ON public.api_keys FROM anon, authenticated;

-- Transactions: owner read-only
DROP POLICY IF EXISTS "transactions_select_own" ON public.transactions;
CREATE POLICY "transactions_select_own"
  ON public.transactions FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Payouts: owner read-only
DROP POLICY IF EXISTS "payouts_select_own" ON public.payouts;
CREATE POLICY "payouts_select_own"
  ON public.payouts FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Audit Logs: owner read-only
DROP POLICY IF EXISTS "audit_logs_select_own" ON public.audit_logs;
CREATE POLICY "audit_logs_select_own"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- platform_revenue_ledger, payment_webhook_events, payout_webhook_events:
-- Intentionally NO SELECT/INSERT/UPDATE/DELETE policies for anon/authenticated.
-- Only service_role (bypasses RLS) may access them.
REVOKE ALL ON public.platform_revenue_ledger FROM anon, authenticated;
REVOKE ALL ON public.payment_webhook_events FROM anon, authenticated;
REVOKE ALL ON public.payout_webhook_events FROM anon, authenticated;

-- ============================================================
-- Auto-provision profile & wallet on new Auth signup (No KYC!)
-- ============================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, qris_merchant_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name', split_part(COALESCE(NEW.email, 'Merchant'), '@', 1)),
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name', 'AuroraPay Merchant')
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.wallets (user_id, pending_balance, available_balance, locked_balance)
  VALUES (NEW.id, 0, 0, 0)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- ============================================================
-- Supabase Realtime Publication
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'wallets'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.wallets;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'transactions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.transactions;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'payouts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.payouts;
  END IF;
END;
$$;

-- ============================================================
-- Supabase Storage Bucket for User QRIS Uploads
-- ============================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'qris-uploads',
  'qris-uploads',
  true,
  2097152,
  ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "qris_uploads_select_public" ON storage.objects;
CREATE POLICY "qris_uploads_select_public"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'qris-uploads');

DROP POLICY IF EXISTS "qris_uploads_insert_own" ON storage.objects;
CREATE POLICY "qris_uploads_insert_own"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'qris-uploads' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "qris_uploads_update_own" ON storage.objects;
CREATE POLICY "qris_uploads_update_own"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'qris-uploads' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "qris_uploads_delete_own" ON storage.objects;
CREATE POLICY "qris_uploads_delete_own"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'qris-uploads' AND (storage.foldername(name))[1] = auth.uid()::text);
