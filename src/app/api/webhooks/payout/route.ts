import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyCallbackToken, verifyHmacSha256Signature } from "@/lib/auth/webhook";

const payoutWebhookSchema = z.object({
  event_id: z.string().trim().min(4),
  payout_id: z.string().uuid(),
  status: z.enum(["settled", "failed"]),
  provider_ref: z.string().trim().optional().nullable(),
  failure_reason: z.string().trim().optional().nullable(),
});

const xenditPayoutWebhookSchema = z.object({
  event: z.string(),
  created: z.string().optional(),
  data: z.object({
    id: z.string(),
    reference_id: z.string().uuid(),
    status: z.string(),
    failure_code: z.string().optional().nullable(),
  }),
});

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const secret = process.env.PAYOUT_WEBHOOK_SECRET;

  const signature =
    req.headers.get("x-signature") ||
    req.headers.get("x-aurorapay-signature") ||
    req.headers.get("x-webhook-signature");
  const callbackToken = req.headers.get("x-callback-token");

  const isHmacValid = verifyHmacSha256Signature(rawBody, signature, secret);
  const isTokenValid = verifyCallbackToken(callbackToken, secret);

  if (!isHmacValid && !isTokenValid) {
    return NextResponse.json(
      { error: "INVALID_SIGNATURE", message: "Signature atau callback token webhook payout tidak valid." },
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

  let eventId: string;
  let payoutId: string;
  let status: "settled" | "failed";
  let providerRef: string | null = null;
  let failureReason: string | null = null;

  const standardParsed = payoutWebhookSchema.safeParse(json);
  if (standardParsed.success) {
    eventId = standardParsed.data.event_id;
    payoutId = standardParsed.data.payout_id;
    status = standardParsed.data.status;
    providerRef = standardParsed.data.provider_ref ?? null;
    failureReason = standardParsed.data.failure_reason ?? null;
  } else {
    const xenditParsed = xenditPayoutWebhookSchema.safeParse(json);
    if (!xenditParsed.success) {
      return NextResponse.json(
        {
          error: "VALIDATION_ERROR",
          message: standardParsed.error.issues[0]?.message || "Payload webhook payout tidak valid.",
        },
        { status: 400 }
      );
    }

    const evt = xenditParsed.data;
    const normalizedStatus = evt.data.status.toUpperCase();
    if (evt.event === "payout.succeeded" || normalizedStatus === "SUCCEEDED") {
      status = "settled";
    } else if (
      evt.event === "payout.failed" ||
      normalizedStatus === "FAILED" ||
      normalizedStatus === "CANCELLED" ||
      normalizedStatus === "REVERSED"
    ) {
      status = "failed";
    } else {
      // Ignore intermediate non-final events (e.g. payout.accepted)
      return NextResponse.json({ ok: true, ignored: true, event: evt.event });
    }

    eventId = `xnd_${evt.data.id}_${normalizedStatus}`;
    payoutId = evt.data.reference_id;
    providerRef = evt.data.id;
    failureReason = evt.data.failure_code ?? null;
  }

  const admin = createAdminClient();

  // Deduplicate event_id
  const { error: dedupeError } = await admin.from("payout_webhook_events").insert({
    event_id: eventId,
    payout_id: payoutId,
    status,
  });

  if (dedupeError) {
    if (dedupeError.code === "23505") {
      return NextResponse.json({ ok: true, deduplicated: true });
    }
    return NextResponse.json(
      { error: "DATABASE_ERROR", message: "Gagal mencatat event webhook payout." },
      { status: 500 }
    );
  }

  const { data, error } = await admin.rpc("finalize_payout", {
    p_payout_id: payoutId,
    p_success: status === "settled",
    p_provider_ref: providerRef,
    p_failure_reason: failureReason,
  });

  if (error) {
    return NextResponse.json(
      { error: "RPC_ERROR", message: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, result: data });
}
