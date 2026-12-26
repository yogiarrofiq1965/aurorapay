-- ============================================================
-- AuroraPay Migration 005: Explicit Table & Column Grants Fix
-- Fixes HTTP 403 / PostgreSQL error 42501 (permission denied)
-- ============================================================

-- 1. Schema usage
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- 2. Full access for backend service_role (Next.js Route Handlers & Webhooks)
GRANT ALL PRIVILEGES ON TABLE
  public.profiles,
  public.wallets,
  public.api_keys,
  public.transactions,
  public.payouts,
  public.payment_webhook_events,
  public.payout_webhook_events,
  public.platform_revenue_ledger,
  public.audit_logs
TO service_role;

GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;

GRANT EXECUTE ON FUNCTION
  public.set_user_payout_pin(uuid, text),
  public.create_payout_with_pin(uuid, text, text, text, bigint, text, text, text, text),
  public.finalize_payout(uuid, boolean, text, text),
  public.run_due_settlements_wib(integer),
  public.mark_transaction_paid_atomic(uuid, interval)
TO service_role;

-- 3. Strict least-privilege grants for authenticated users (protected by RLS)
REVOKE ALL ON TABLE
  public.platform_revenue_ledger,
  public.payment_webhook_events,
  public.payout_webhook_events
FROM anon, authenticated;

-- profiles: expose only safe columns (never pin_hash, pin_attempts, pin_locked_until)
REVOKE ALL ON TABLE public.profiles FROM anon, authenticated;
GRANT SELECT (id, email, full_name, theme_pref, qris_merchant_name, qris_image_path, created_at)
  ON public.profiles TO authenticated;
GRANT UPDATE (full_name, theme_pref, qris_merchant_name, qris_image_path)
  ON public.profiles TO authenticated;

-- wallets: read-only (mutations strictly via SECURITY DEFINER RPC)
REVOKE ALL ON TABLE public.wallets FROM anon, authenticated;
GRANT SELECT ON public.wallets TO authenticated;

-- api_keys: read-only safe metadata (never key_hash)
REVOKE ALL ON TABLE public.api_keys FROM anon, authenticated;
GRANT SELECT (id, user_id, name, key_prefix, is_active, last_used_at, created_at)
  ON public.api_keys TO authenticated;

-- transactions: read-only for owner (mutations strictly server-side)
REVOKE ALL ON TABLE public.transactions FROM anon, authenticated;
GRANT SELECT (id, user_id, external_id, amount, method, qris_mode, status, metadata, settle_after, settled_at, settled_at_wib, created_at)
  ON public.transactions TO authenticated;

-- payouts: read-only for owner (mutations strictly server-side)
REVOKE ALL ON TABLE public.payouts FROM anon, authenticated;
GRANT SELECT ON public.payouts TO authenticated;

-- audit_logs: read-only for owner
REVOKE ALL ON TABLE public.audit_logs FROM anon, authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
