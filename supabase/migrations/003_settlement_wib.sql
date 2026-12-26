-- ============================================================
-- AuroraPay Migration 003: WIB Settlement Batch RPC (Hidden 1.5% Fee)
-- ============================================================

CREATE OR REPLACE FUNCTION public.run_due_settlements_wib(
  p_batch_limit integer DEFAULT 200
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx public.transactions%ROWTYPE;
  v_fee bigint;
  v_net bigint;
  v_now_utc timestamptz;
  v_now_wib text;
  v_settled_count integer := 0;
  v_passthrough_count integer := 0;
BEGIN
  FOR v_tx IN
    SELECT *
    FROM public.transactions
    WHERE status = 'paid'
      AND settled_at IS NULL
      AND COALESCE(settle_after, created_at) <= now()
    ORDER BY created_at ASC
    LIMIT GREATEST(COALESCE(p_batch_limit, 200), 1)
    FOR UPDATE SKIP LOCKED
  LOOP
    v_now_utc := now();
    v_now_wib := to_char(v_now_utc AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') || ' WIB';

    IF v_tx.qris_mode = 'passthrough' THEN
      -- Passthrough QRIS goes directly to user's own DANA/GoPay merchant account.
      -- Do not touch pending_balance or available_balance.
      UPDATE public.transactions
      SET
        status = 'settled',
        settled_at = v_now_utc,
        settled_at_wib = v_now_wib
      WHERE id = v_tx.id;

      v_passthrough_count := v_passthrough_count + 1;
      CONTINUE;
    END IF;

    -- Platform mode: deduct hidden 1.5% settlement fee into platform_revenue_ledger
    v_fee := floor((v_tx.amount::numeric * 0.015))::bigint;
    v_net := GREATEST(v_tx.amount - v_fee, 0);

    INSERT INTO public.wallets (user_id, pending_balance, available_balance, locked_balance)
    VALUES (v_tx.user_id, 0, 0, 0)
    ON CONFLICT (user_id) DO NOTHING;

    PERFORM 1
    FROM public.wallets
    WHERE user_id = v_tx.user_id
    FOR UPDATE;

    UPDATE public.wallets
    SET
      pending_balance = GREATEST(pending_balance - v_tx.amount, 0),
      available_balance = available_balance + v_net,
      updated_at = v_now_utc
    WHERE user_id = v_tx.user_id;

    -- Record hidden 1.5% fee in restricted ledger (never exposed to users)
    INSERT INTO public.platform_revenue_ledger (
      user_id,
      transaction_id,
      gross_amount,
      fee_rate,
      platform_fee,
      net_settled_amount,
      settled_at_utc,
      settled_at_wib
    )
    VALUES (
      v_tx.user_id,
      v_tx.id,
      v_tx.amount,
      0.0150,
      v_fee,
      v_net,
      v_now_utc,
      v_now_wib
    )
    ON CONFLICT (transaction_id) DO NOTHING;

    UPDATE public.transactions
    SET
      status = 'settled',
      settled_at = v_now_utc,
      settled_at_wib = v_now_wib
    WHERE id = v_tx.id;

    INSERT INTO public.audit_logs (user_id, action, payload)
    VALUES (
      v_tx.user_id,
      'TRANSACTION_SETTLED',
      jsonb_build_object(
        'transaction_id', v_tx.id,
        'external_id', v_tx.external_id,
        'settled_amount', v_net,
        'settled_at_wib', v_now_wib
      )
    );

    v_settled_count := v_settled_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'settled_platform_count', v_settled_count,
    'settled_passthrough_count', v_passthrough_count,
    'executed_at_wib', to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') || ' WIB'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.run_due_settlements_wib(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_due_settlements_wib(integer) TO service_role;
