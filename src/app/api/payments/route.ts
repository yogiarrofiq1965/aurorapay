import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateBearerUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";

const createPaymentLinkSchema = z.object({
  external_id: z.string().trim().min(3, "External ID minimal 3 karakter").max(120),
  amount: z.number().int("Nominal harus bilangan bulat").min(1000, "Minimal nominal Rp1.000"),
  qris_mode: z.enum(["platform", "passthrough"]).optional(),
  description: z.string().trim().max(200).optional(),
});

export async function POST(req: NextRequest) {
  const session = await authenticateBearerUser(req);
  if (!session) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "Silakan login terlebih dahulu." },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = createPaymentLinkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message || "Data tagihan tidak valid.",
      },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("qris_merchant_name, qris_image_path")
    .eq("id", session.user.id)
    .maybeSingle();

  const resolvedMode =
    parsed.data.qris_mode ?? (profile?.qris_image_path ? "passthrough" : "platform");

  let qrisPublicUrl: string | null = null;
  if (profile?.qris_image_path) {
    qrisPublicUrl = admin.storage
      .from("qris-uploads")
      .getPublicUrl(profile.qris_image_path).data.publicUrl;
  }

  const { data, error } = await admin
    .from("transactions")
    .insert({
      user_id: session.user.id,
      external_id: parsed.data.external_id,
      amount: parsed.data.amount,
      method: "qris",
      qris_mode: resolvedMode,
      status: "pending",
      metadata: {
        source: "dashboard",
        description: parsed.data.description || "",
        qris_merchant_name: profile?.qris_merchant_name || "AuroraPay Merchant",
        qris_image_path: profile?.qris_image_path || null,
        qris_image_url: qrisPublicUrl,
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

  await admin.from("audit_logs").insert({
    user_id: session.user.id,
    action: "PAYMENT_LINK_CREATED",
    payload: {
      transaction_id: data.id,
      external_id: data.external_id,
      amount: data.amount,
      qris_mode: data.qris_mode,
    },
  });

  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    req.nextUrl.origin;

  return NextResponse.json(
    {
      data,
      checkout_url: `${appUrl.replace(/\/+$/, "")}/pay/${data.id}`,
    },
    { status: 201 }
  );
}
