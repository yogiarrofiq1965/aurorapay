import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateBearerUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPayoutProviderMode } from "@/lib/providers/payout-provider";

const createSandboxPaymentSchema = z.object({
  external_id: z.string().trim().min(3).max(120),
  amount: z.number().int().min(1000),
  qris_mode: z.enum(["platform", "passthrough"]).default("platform"),
});

export async function POST(req: NextRequest) {
  const session = await authenticateBearerUser(req);
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  if (getPayoutProviderMode() !== "mock") {
    return NextResponse.json(
      {
        error: "FORBIDDEN",
        message: "Pembuatan pembayaran sandbox hanya tersedia saat PAYOUT_PROVIDER_MODE=mock.",
      },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = createSandboxPaymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Input tidak valid." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("qris_merchant_name, qris_image_path")
    .eq("id", session.user.id)
    .maybeSingle();

  const { data, error } = await admin
    .from("transactions")
    .insert({
      user_id: session.user.id,
      external_id: parsed.data.external_id,
      amount: parsed.data.amount,
      method: "qris",
      qris_mode: parsed.data.qris_mode,
      status: "pending",
      metadata: {
        sandbox: true,
        qris_merchant_name: profile?.qris_merchant_name || "AuroraPay Merchant",
        qris_image_path: profile?.qris_image_path || null,
      },
    })
    .select(
      "id, user_id, external_id, amount, method, qris_mode, status, metadata, settle_after, settled_at, settled_at_wib, created_at"
    )
    .single();

  if (error) {
    return NextResponse.json(
      { error: "CREATE_FAILED", message: error.message },
      { status: 400 }
    );
  }

  return NextResponse.json({ data }, { status: 201 });
}

// Simulate webhook paid in mock mode only
export async function PATCH(req: NextRequest) {
  const session = await authenticateBearerUser(req);
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  if (getPayoutProviderMode() !== "mock") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Simulasi hanya tersedia pada mode mock." },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = z
    .object({
      transaction_id: z.string().uuid(),
      settle_now: z.boolean().optional().default(false),
    })
    .safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: tx } = await admin
    .from("transactions")
    .select("id, user_id")
    .eq("id", parsed.data.transaction_id)
    .eq("user_id", session.user.id)
    .maybeSingle();

  if (!tx) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  const { data: paidData, error: paidError } = await admin.rpc(
    "mark_transaction_paid_atomic",
    {
      p_transaction_id: tx.id,
      p_settle_delay: parsed.data.settle_now ? "0 seconds" : "1 hour",
    }
  );

  if (paidError) {
    return NextResponse.json({ error: paidError.message }, { status: 400 });
  }

  if (parsed.data.settle_now) {
    await admin.rpc("run_due_settlements_wib", { p_batch_limit: 50 });
  }

  return NextResponse.json({ ok: true, result: paidData });
}
