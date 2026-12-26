import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyCallbackToken, verifyHmacSha256Signature } from "@/lib/auth/webhook";

const paymentWebhookSchema = z.object({
  event_id: z.string().trim().min(4),
  transaction_id: z.string().uuid(),
  status: z.enum(["paid", "expired", "failed"]),
  settle_delay_minutes: z.number().int().min(0).max(10080).optional(),
});

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;

  const signature =
    req.headers.get("x-signature") ||
    req.headers.get("x-aurorapay-signature") ||
    req.headers.get("x-webhook-signature");
  const callbackToken = req.headers.get("x-callback-token");

  const isHmacValid = verifyHmacSha256Signature(rawBody, signature, secret);
  const isTokenValid = verifyCallbackToken(callbackToken, secret);

  if (!isHmacValid && !isTokenValid) {
    return NextResponse.json(
      { error: "INVALID_SIGNATURE", message: "Signature atau callback token webhook tidak valid." },
      { status: 401 }
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { error: "INVALID_JSON", message: "Body webhook harus berupa JSON valid." },
      { status: 400 }
    );
  }

  const parsed = paymentWebhookSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Payload tidak valid." },
      { status: 400 }
    );
  }

  const { event_id, transaction_id, status, settle_delay_minutes } = parsed.data;
  const admin = createAdminClient();

  // Deduplicate event_id
  const { error: dedupeError } = await admin.from("payment_webhook_events").insert({
    event_id,
    transaction_id,
    status,
  });

  if (dedupeError) {
    if (dedupeError.code === "23505") {
      return NextResponse.json({ ok: true, deduplicated: true });
    }
    return NextResponse.json(
      { error: "DATABASE_ERROR", message: "Gagal mencatat event webhook." },
      { status: 500 }
    );
  }

  if (status === "paid") {
    const settleDelayInterval =
      typeof settle_delay_minutes === "number"
        ? `${settle_delay_minutes} minutes`
        : "1 hour";

    const { data, error } = await admin.rpc("mark_transaction_paid_atomic", {
      p_transaction_id: transaction_id,
      p_settle_delay: settleDelayInterval,
    });

    if (error) {
      return NextResponse.json(
        { error: "RPC_ERROR", message: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, result: data });
  }

  // Handle expired / failed only if transaction is still pending
  await admin
    .from("transactions")
    .update({ status })
    .eq("id", transaction_id)
    .eq("status", "pending");

  return NextResponse.json({ ok: true, status });
}
