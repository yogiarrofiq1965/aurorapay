-- ============================================================
-- AuroraPay Migration 002: Atomic Payout & PIN Verification RPCs
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Set or update AuroraPay 6-digit payout PIN (bcrypt hashed via pgcrypto)
CREATE OR REPLACE FUNCTION public.set_user_payout_pin(
  p_user_id uuid,
  p_pin_plain text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF p_pin_plain IS NULL OR p_pin_plain !~ '^\d{6}$' THEN
    RAISE EXCEPTION 'PIN harus berupa tepat 6 digit angka.';
  END IF;

  UPDATE public.profiles
  SET
    pin_hash = crypt(p_pin_plain, gen_salt('bf', 10)),
    pin_attempts = 0,
    pin_locked_until = NULL
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil pengguna tidak ditemukan.';
  END IF;

  INSERT INTO public.audit_logs (user_id, action, payload)
  VALUES (
    p_user_id,
    'PIN_UPDATED',
    jsonb_build_object('updated_at_wib', to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') || ' WIB')
  );

  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.set_user_payout_pin(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_user_payout_pin(uuid, text) TO service_role;

-- 2. Create Payout with Atomic PIN Verification & Balance Lock
CREATE OR REPLACE FUNCTION public.create_payout_with_pin(
  p_user_id uuid,
  p_channel_type text,
  p_provider_code text,
  p_account_number text,
  p_amount bigint,
  p_schedule_type text,
  p_idempotency_key text,
  p_pin_plain text,
  p_provider_mode text DEFAULT 'mock'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_fee constant bigint := 1500;
  v_total bigint;
  v_existing public.payouts%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_wallet public.wallets%ROWTYPE;
  v_payout public.payouts%ROWTYPE;
  v_new_attempts integer;
  v_locked_until timestamptz;
BEGIN
  -- Basic validations
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Nominal pencairan harus lebih besar dari 0.';
  END IF;

  IF p_channel_type NOT IN ('ewallet', 'mbanking') THEN
    RAISE EXCEPTION 'Kanal tujuan tidak valid. Pilih ewallet atau mbanking.';
  END IF;

  IF p_schedule_type NOT IN ('realtime', 'scheduled') THEN
    RAISE EXCEPTION 'Waktu eksekusi tidak valid.';
  END IF;

  IF p_provider_mode NOT IN ('mock', 'live_payout') THEN
    RAISE EXCEPTION 'Mode provider payout tidak valid.';
  END IF;

  IF p_idempotency_key IS NULL OR char_length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'Idempotency key minimal 8 karakter.';
  END IF;

  IF p_pin_plain IS NULL OR p_pin_plain !~ '^\d{6}$' THEN
    RAISE EXCEPTION 'PIN AuroraPay harus berupa 6 digit angka.';
  END IF;

  -- Check idempotency duplicate first (no double-debit)
  SELECT * INTO v_existing
  FROM public.payouts
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF v_existing.user_id <> p_user_id THEN
      RAISE EXCEPTION 'Idempotency key sudah digunakan.';
    END IF;
    RETURN jsonb_build_object(
      'replayed', true,
      'payout', to_jsonb(v_existing)
    );
  END IF;

  -- Lock profile row for PIN verification & rate-limiting
  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil pengguna tidak ditemukan.';
  END IF;

  IF v_profile.pin_hash IS NULL THEN
    RAISE EXCEPTION 'PIN pencairan AuroraPay belum diatur. Silakan atur di menu Keamanan terlebih dahulu.';
  END IF;

  IF v_profile.pin_locked_until IS NOT NULL AND v_profile.pin_locked_until > now() THEN
    RAISE EXCEPTION 'PIN terkunci sementara hingga % karena terlalu banyak percobaan salah.',
      to_char(v_profile.pin_locked_until AT TIME ZONE 'Asia/Jakarta', 'HH24:MI:SS') || ' WIB';
  END IF;

  -- Verify bcrypt PIN hash
  IF crypt(p_pin_plain, v_profile.pin_hash) <> v_profile.pin_hash THEN
    v_new_attempts := v_profile.pin_attempts + 1;

    IF v_new_attempts >= 5 THEN
      v_locked_until := now() + interval '15 minutes';
      UPDATE public.profiles
      SET pin_attempts = 0, pin_locked_until = v_locked_until
      WHERE id = p_user_id;

      INSERT INTO public.audit_logs (user_id, action, payload)
      VALUES (
        p_user_id,
        'PIN_LOCKED',
        jsonb_build_object(
          'attempts', v_new_attempts,
          'locked_until_wib', to_char(v_locked_until AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') || ' WIB'
        )
      );

      RETURN jsonb_build_object(
        'error', true,
        'code', 'PIN_LOCKED',
        'message', 'PIN salah 5 kali berturut-turut. Akun pencairan dikunci selama 15 menit.'
      );
    ELSE
      UPDATE public.profiles
      SET pin_attempts = v_new_attempts
      WHERE id = p_user_id;

      INSERT INTO public.audit_logs (user_id, action, payload)
      VALUES (
        p_user_id,
        'PIN_FAILED',
        jsonb_build_object('attempts', v_new_attempts, 'remaining', 5 - v_new_attempts)
      );

      RETURN jsonb_build_object(
        'error', true,
        'code', 'PIN_INVALID',
        'message', format('PIN AuroraPay salah. Sisa percobaan: %s kali.', 5 - v_new_attempts)
      );
    END IF;
  END IF;

  -- PIN valid: reset failure counters
  UPDATE public.profiles
  SET pin_attempts = 0, pin_locked_until = NULL
  WHERE id = p_user_id;

  -- Ensure wallet row exists and lock it
  INSERT INTO public.wallets (user_id, pending_balance, available_balance, locked_balance)
  VALUES (p_user_id, 0, 0, 0)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_wallet
  FROM public.wallets
  WHERE user_id = p_user_id
  FOR UPDATE;

  v_total := p_amount + v_fee;

  IF v_wallet.available_balance < v_total THEN
    RAISE EXCEPTION 'Saldo tersedia tidak mencukupi. Dibutuhkan Rp% (termasuk biaya transfer Rp1.500).',
      to_char(v_total, 'FM999,999,999,999');
  END IF;

  -- Move amount + fee from available_balance to locked_balance
  UPDATE public.wallets
  SET
    available_balance = available_balance - v_total,
    locked_balance = locked_balance + v_total,
    updated_at = now()
  WHERE user_id = p_user_id;

  -- Insert payout record with status 'processing'
  INSERT INTO public.payouts (
    user_id,
    channel_type,
    provider_code,
    account_number,
    amount,
    transfer_fee,
    schedule_type,
    status,
    provider_mode,
    idempotency_key
  )
  VALUES (
    p_user_id,
    p_channel_type,
    upper(trim(p_provider_code)),
    trim(p_account_number),
    p_amount,
    v_fee,
    p_schedule_type,
    'processing',
    p_provider_mode,
    trim(p_idempotency_key)
  )
  RETURNING * INTO v_payout;

  INSERT INTO public.audit_logs (user_id, action, payload)
  VALUES (
    p_user_id,
    'PAYOUT_LOCKED',
    jsonb_build_object(
      'payout_id', v_payout.id,
      'channel_type', v_payout.channel_type,
      'provider_code', v_payout.provider_code,
      'amount', v_payout.amount,
      'transfer_fee', v_payout.transfer_fee,
      'provider_mode', v_payout.provider_mode,
      'idempotency_key', v_payout.idempotency_key,
      'created_at_wib', to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') || ' WIB'
    )
  );

  RETURN jsonb_build_object(
    'replayed', false,
    'payout', to_jsonb(v_payout)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_payout_with_pin(uuid, text, text, text, bigint, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_payout_with_pin(uuid, text, text, text, bigint, text, text, text, text) TO service_role;

-- 3. Finalize Payout (Settled or Failed)
CREATE OR REPLACE FUNCTION public.finalize_payout(
  p_payout_id uuid,
  p_success boolean,
  p_provider_ref text DEFAULT NULL,
  p_failure_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payout public.payouts%ROWTYPE;
  v_wallet public.wallets%ROWTYPE;
  v_total bigint;
BEGIN
  SELECT * INTO v_payout
  FROM public.payouts
  WHERE id = p_payout_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data payout tidak ditemukan.';
  END IF;

  -- Idempotent guard: already finalized
  IF v_payout.status IN ('settled', 'failed') THEN
    RETURN jsonb_build_object(
      'already_finalized', true,
      'payout', to_jsonb(v_payout)
    );
  END IF;

  SELECT * INTO v_wallet
  FROM public.wallets
  WHERE user_id = v_payout.user_id
  FOR UPDATE;

  v_total := v_payout.amount + v_payout.transfer_fee;

  IF p_success THEN
    UPDATE public.wallets
    SET
      locked_balance = GREATEST(locked_balance - v_total, 0),
      updated_at = now()
    WHERE user_id = v_payout.user_id;

    UPDATE public.payouts
    SET
      status = 'settled',
      provider_ref = COALESCE(p_provider_ref, provider_ref),
      failure_reason = NULL,
      updated_at = now()
    WHERE id = p_payout_id
    RETURNING * INTO v_payout;

    INSERT INTO public.audit_logs (user_id, action, payload)
    VALUES (
      v_payout.user_id,
      'PAYOUT_SETTLED',
      jsonb_build_object(
        'payout_id', v_payout.id,
        'provider_ref', v_payout.provider_ref,
        'amount', v_payout.amount,
        'transfer_fee', v_payout.transfer_fee,
        'settled_at_wib', to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') || ' WIB'
      )
    );
  ELSE
    UPDATE public.wallets
    SET
      locked_balance = GREATEST(locked_balance - v_total, 0),
      available_balance = available_balance + v_total,
      updated_at = now()
    WHERE user_id = v_payout.user_id;

    UPDATE public.payouts
    SET
      status = 'failed',
      provider_ref = COALESCE(p_provider_ref, provider_ref),
      failure_reason = COALESCE(p_failure_reason, 'Transfer gagal diproses oleh provider.'),
      updated_at = now()
    WHERE id = p_payout_id
    RETURNING * INTO v_payout;

    INSERT INTO public.audit_logs (user_id, action, payload)
    VALUES (
      v_payout.user_id,
      'PAYOUT_FAILED',
      jsonb_build_object(
        'payout_id', v_payout.id,
        'provider_ref', v_payout.provider_ref,
        'failure_reason', v_payout.failure_reason,
        'refunded_total', v_total,
        'failed_at_wib', to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') || ' WIB'
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'already_finalized', false,
    'payout', to_jsonb(v_payout)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_payout(uuid, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_payout(uuid, boolean, text, text) TO service_role;
