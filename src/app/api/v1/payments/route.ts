import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApiKey } from "@/lib/auth/api-key";
import { createAdminClient } from "@/lib/supabase/admin";

const createPaymentSchema = z.object({
  external_id: z.string().trim().min(3, "external_id minimal 3 karakter").max(120),
  amount: z.number().int("amount harus bilangan bulat").min(1000, "Minimal nominal Rp1.000"),
  method: z.string().trim().min(2).max(40).optional().default("qris"),
  qris_mode: z.enum(["platform", "passthrough"]).optional(),
  metadata: z.record(z.unknown()).optional().default({}),
});

export async function POST(req: NextRequest) {
  const apiKey = await authenticateApiKey(req);
  if (!apiKey) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "API Key tidak valid atau tidak aktif." },
      { status: 401 }
    );
  }

  const idempotencyKey = (req.headers.get("idempotency-key") || "").trim();
  if (idempotencyKey.length < 8) {
    return NextResponse.json(
      {
        error: "INVALID_IDEMPOTENCY_KEY",
        message: "Header Idempotency-Key wajib diisi (minimal 8 karakter).",
      },
      { status: 400 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = createPaymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message || "Payload tidak valid.",
        issues: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const { external_id, amount, method, qris_mode, metadata } = parsed.data;
  const admin = createAdminClient();

  // Check idempotent replay by (user_id, external_id)
  const { data: existingTx } = await admin
    .from("transactions")
    .select(
      "id, user_id, external_id, amount, method, qris_mode, status, metadata, settle_after, settled_at, settled_at_wib, created_at"
    )
    .eq("user_id", apiKey.userId)
    .eq("external_id", external_id)
    .maybeSingle();

  if (existingTx) {
    return NextResponse.json(
      {
        replayed: true,
        data: existingTx,
      },
      { status: 200 }
    );
  }

  // Pull merchant QRIS profile settings
  const { data: profile } = await admin
    .from("profiles")
    .select("qris_merchant_name, qris_image_path")
    .eq("id", apiKey.userId)
    .maybeSingle();

  const resolvedQrisMode =
    qris_mode ?? (profile?.qris_image_path ? "passthrough" : "platform");

  let qrisPublicUrl: string | null = null;
  if (profile?.qris_image_path) {
    const { data: publicUrlData } = admin.storage
      .from("qris-uploads")
      .getPublicUrl(profile.qris_image_path);
    qrisPublicUrl = publicUrlData.publicUrl;
  }

  const enrichedMetadata: Record<string, unknown> = {
    ...metadata,
    idempotency_key: idempotencyKey,
    qris_merchant_name: profile?.qris_merchant_name || "AuroraPay Merchant",
    qris_image_path: profile?.qris_image_path || null,
    qris_image_url: qrisPublicUrl,
  };

  const { data: createdTx, error: insertError } = await admin
    .from("transactions")
    .insert({
      user_id: apiKey.userId,
      external_id,
      amount,
      method: method.toLowerCase(),
      qris_mode: resolvedQrisMode,
      status: "pending",
      metadata: enrichedMetadata,
    })
    .select(
      "id, user_id, external_id, amount, method, qris_mode, status, metadata, settle_after, settled_at, settled_at_wib, created_at"
    )
    .single();

  if (insertError) {
    // Handle race condition duplicate external_id gracefully
    if (insertError.code === "23505") {
      const { data: raceTx } = await admin
        .from("transactions")
        .select(
          "id, user_id, external_id, amount, method, qris_mode, status, metadata, settle_after, settled_at, settled_at_wib, created_at"
        )
        .eq("user_id", apiKey.userId)
        .eq("external_id", external_id)
        .maybeSingle();

      if (raceTx) {
        return NextResponse.json({ replayed: true, data: raceTx }, { status: 200 });
      }
    }

    return NextResponse.json(
      { error: "DATABASE_ERROR", message: "Gagal membuat transaksi pembayaran." },
      { status: 500 }
    );
  }

  // Record audit trail
  await admin.from("audit_logs").insert({
    user_id: apiKey.userId,
    action: "PAYMENT_CREATED",
    payload: {
      transaction_id: createdTx.id,
      external_id: createdTx.external_id,
      amount: createdTx.amount,
      qris_mode: createdTx.qris_mode,
      idempotency_key: idempotencyKey,
      api_key_prefix: apiKey.keyPrefix,
    },
  });

  return NextResponse.json(
    {
      replayed: false,
      data: createdTx,
    },
    { status: 201 }
  );
}
