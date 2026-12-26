import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateBearerUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPayoutAdapter, getPayoutProviderMode } from "@/lib/providers/payout-provider";
import type { Payout } from "@/types";

const createPayoutSchema = z.object({
  channel_type: z.enum(["ewallet", "mbanking"]),
  provider_code: z.string().trim().min(2).max(30),
  account_number: z.string().trim().min(5, "Nomor tujuan minimal 5 digit").max(40),
  account_holder_name: z.string().trim().min(2).max(120).optional(),
  amount: z.number().int("Nominal harus bilangan bulat").min(1000, "Minimal pencairan Rp1.000"),
  schedule_type: z.enum(["realtime", "scheduled"]).default("realtime"),
  idempotency_key: z.string().trim().min(8, "idempotency_key minimal 8 karakter").max(120),
  pin: z.string().regex(/^\d{6}$/, "PIN AuroraPay harus 6 digit angka"),
});

export async function POST(req: NextRequest) {
  const session = await authenticateBearerUser(req);
  if (!session) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "Sesi login tidak valid. Silakan login kembali." },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = createPayoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message || "Data pencairan tidak valid.",
      },
      { status: 400 }
    );
  }

  const {
    channel_type,
    provider_code,
    account_number,
    account_holder_name,
    amount,
    schedule_type,
    idempotency_key,
    pin,
  } = parsed.data;

  const providerMode = getPayoutProviderMode();
  const admin = createAdminClient();

  // 1. Verify PIN & atomically lock balance via SECURITY DEFINER RPC
  const { data: rpcResult, error: rpcError } = await admin.rpc("create_payout_with_pin", {
    p_user_id: session.user.id,
    p_channel_type: channel_type,
    p_provider_code: provider_code.toUpperCase(),
    p_account_number: account_number,
    p_amount: amount,
    p_schedule_type: schedule_type,
    p_idempotency_key: idempotency_key,
    p_pin_plain: pin,
    p_provider_mode: providerMode,
  });

  if (rpcError) {
    return NextResponse.json(
      { error: "PAYOUT_REJECTED", message: rpcError.message },
      { status: 400 }
    );
  }

  const resultObj = rpcResult as {
    error?: boolean;
    code?: string;
    message?: string;
    replayed?: boolean;
    payout?: Payout;
  };

  if (resultObj?.error) {
    const status = resultObj.code === "PIN_LOCKED" ? 429 : 403;
    return NextResponse.json(
      { error: resultObj.code || "PIN_INVALID", message: resultObj.message || "PIN tidak valid." },
      { status }
    );
  }

  const payout = resultObj?.payout;
  if (!payout) {
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Gagal memproses pencairan." },
      { status: 500 }
    );
  }

  // If replayed idempotency request, return existing payout directly
  if (resultObj.replayed) {
    return NextResponse.json({
      replayed: true,
      data: payout,
    });
  }

  // 2. Dispatch to configured payout adapter (mock or live_payout)
  let adapter;
  try {
    adapter = getPayoutAdapter();
  } catch (err) {
    const message = err instanceof Error ? err.message : "Konfigurasi payout adapter tidak lengkap.";
    const { data: finalized } = await admin.rpc("finalize_payout", {
      p_payout_id: payout.id,
      p_success: false,
      p_provider_ref: null,
      p_failure_reason: message,
    });
    return NextResponse.json(
      {
        error: "PROVIDER_CONFIG_ERROR",
        message,
        data: (finalized as { payout?: Payout } | null)?.payout ?? payout,
      },
      { status: 500 }
    );
  }

  const disburseResult = await adapter.disburse({
    payoutId: payout.id,
    idempotencyKey: payout.idempotency_key,
    channelType: payout.channel_type,
    providerCode: payout.provider_code,
    accountNumber: payout.account_number,
    accountHolderName: account_holder_name,
    amount: payout.amount,
    scheduleType: payout.schedule_type,
  });

  // 3. Finalize immediately if settled/failed, otherwise save provider_ref and wait for webhook
  if (disburseResult.status === "settled" || disburseResult.status === "failed") {
    const { data: finalized } = await admin.rpc("finalize_payout", {
      p_payout_id: payout.id,
      p_success: disburseResult.status === "settled",
      p_provider_ref: disburseResult.providerRef,
      p_failure_reason: disburseResult.failureReason ?? null,
    });

    const finalPayout = (finalized as { payout?: Payout } | null)?.payout ?? payout;
    return NextResponse.json(
      {
        replayed: false,
        data: finalPayout,
      },
      { status: disburseResult.status === "settled" ? 200 : 422 }
    );
  }

  // Still processing: update provider_ref and await webhook
  const { data: updated } = await admin
    .from("payouts")
    .update({
      provider_ref: disburseResult.providerRef,
      updated_at: new Date().toISOString(),
    })
    .eq("id", payout.id)
    .select("*")
    .single();

  return NextResponse.json(
    {
      replayed: false,
      data: updated ?? payout,
    },
    { status: 202 }
  );
}
