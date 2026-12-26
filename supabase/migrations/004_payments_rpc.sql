-- ============================================================
-- AuroraPay Migration 004: Atomic Mark Transaction Paid RPC
-- ============================================================

CREATE OR REPLACE FUNCTION public.mark_transaction_paid_atomic(
  p_transaction_id uuid,
  p_settle_delay interval DEFAULT interval '1 hour'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx public.transactions%ROWTYPE;
BEGIN
  SELECT * INTO v_tx
  FROM public.transactions
  WHERE id = p_transaction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaksi tidak ditemukan.';
  END IF;

  -- Idempotent guard: already paid or settled, never double-credit
  IF v_tx.status IN ('paid', 'settled') THEN
    RETURN jsonb_build_object(
      'already_paid', true,
      'transaction', to_jsonb(v_tx)
    );
  END IF;

  -- Ensure wallet row exists and lock it
  INSERT INTO public.wallets (user_id, pending_balance, available_balance, locked_balance)
  VALUES (v_tx.user_id, 0, 0, 0)
  ON CONFLICT (user_id) DO NOTHING;

  PERFORM 1
  FROM public.wallets
  WHERE user_id = v_tx.user_id
  FOR UPDATE;

  -- Only platform-mode transactions accumulate in pending_balance.
  -- Passthrough QRIS goes directly to user's own DANA/GoPay merchant account.
  IF v_tx.qris_mode <> 'passthrough' THEN
    UPDATE public.wallets
    SET
      pending_balance = pending_balance + v_tx.amount,
      updated_at = now()
    WHERE user_id = v_tx.user_id;
  END IF;

  UPDATE public.transactions
  SET
    status = 'paid',
    settle_after = COALESCE(settle_after, now() + COALESCE(p_settle_delay, interval '1 hour'))
  WHERE id = v_tx.id
  RETURNING * INTO v_tx;

  INSERT INTO public.audit_logs (user_id, action, payload)
  VALUES (
    v_tx.user_id,
    'TRANSACTION_PAID',
    jsonb_build_object(
      'transaction_id', v_tx.id,
      'external_id', v_tx.external_id,
      'amount', v_tx.amount,
      'qris_mode', v_tx.qris_mode,
      'credited_pending', v_tx.qris_mode <> 'passthrough',
      'paid_at_wib', to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') || ' WIB'
    )
  );

  RETURN jsonb_build_object(
    'already_paid', false,
    'transaction', to_jsonb(v_tx)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.mark_transaction_paid_atomic(uuid, interval) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_transaction_paid_atomic(uuid, interval) TO service_role;
