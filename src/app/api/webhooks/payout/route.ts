import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyHmacSha256Signature } from "@/lib/auth/webhook";

const payoutWebhookSchema = z.object({
  event_id: z.string().trim().min(4),
  payout_id: z.string().uuid(),
  status: z.enum(["settled", "failed"]),
  provider_ref: z.string().trim().optional().nullable(),
  failure_reason: z.string().trim().optional().nullable(),
});

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature =
    req.headers.get("x-signature") ||
    req.headers.get("x-aurorapay-signature") ||
    req.headers.get("x-webhook-signature");

  const isValid = verifyHmacSha256Signature(
    rawBody,
    signature,
    process.env.PAYOUT_WEBHOOK_SECRET
  );

  if (!isValid) {
    return NextResponse.json(
      { error: "INVALID_SIGNATURE", message: "Signature webhook payout tidak valid." },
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

  const parsed = payoutWebhookSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Payload tidak valid." },
      { status: 400 }
    );
  }

  const { event_id, payout_id, status, provider_ref, failure_reason } = parsed.data;
  const admin = createAdminClient();

  // Deduplicate event_id
  const { error: dedupeError } = await admin.from("payout_webhook_events").insert({
    event_id,
    payout_id,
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
    p_payout_id: payout_id,
    p_success: status === "settled",
    p_provider_ref: provider_ref ?? null,
    p_failure_reason: failure_reason ?? null,
  });

  if (error) {
    return NextResponse.json(
      { error: "RPC_ERROR", message: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, result: data });
}
