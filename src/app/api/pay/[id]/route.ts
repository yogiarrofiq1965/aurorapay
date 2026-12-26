import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json(
      { error: "INVALID_ID", message: "ID pembayaran tidak valid." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: tx, error } = await admin
    .from("transactions")
    .select(
      "id, external_id, amount, method, qris_mode, status, metadata, settled_at_wib, created_at"
    )
    .eq("id", id)
    .maybeSingle();

  if (error || !tx) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: "Tagihan pembayaran tidak ditemukan." },
      { status: 404 }
    );
  }

  const meta = (tx.metadata ?? {}) as Record<string, unknown>;
  let qrisImageUrl =
    typeof meta.qris_image_url === "string" && meta.qris_image_url
      ? meta.qris_image_url
      : null;

  if (!qrisImageUrl && typeof meta.qris_image_path === "string" && meta.qris_image_path) {
    qrisImageUrl = admin.storage
      .from("qris-uploads")
      .getPublicUrl(meta.qris_image_path).data.publicUrl;
  }

  return NextResponse.json({
    data: {
      id: tx.id,
      external_id: tx.external_id,
      amount: tx.amount,
      method: tx.method,
      qris_mode: tx.qris_mode,
      status: tx.status,
      merchant_name:
        typeof meta.qris_merchant_name === "string"
          ? meta.qris_merchant_name
          : "AuroraPay Merchant",
      description: typeof meta.description === "string" ? meta.description : "",
      qris_image_url: qrisImageUrl,
      settled_at_wib: tx.settled_at_wib,
      created_at: tx.created_at,
    },
  });
}
