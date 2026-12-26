import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateBearerUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";

const setPinSchema = z
  .object({
    pin: z.string().regex(/^\d{6}$/, "PIN harus tepat 6 digit angka."),
    confirm_pin: z.string().regex(/^\d{6}$/, "Konfirmasi PIN harus tepat 6 digit angka."),
  })
  .refine((v) => v.pin === v.confirm_pin, {
    message: "PIN dan konfirmasi PIN tidak cocok.",
    path: ["confirm_pin"],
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
  const parsed = setPinSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "PIN tidak valid." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { error } = await admin.rpc("set_user_payout_pin", {
    p_user_id: session.user.id,
    p_pin_plain: parsed.data.pin,
  });

  if (error) {
    return NextResponse.json(
      { error: "PIN_UPDATE_FAILED", message: error.message },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    message: "PIN pencairan AuroraPay 6 digit berhasil disimpan.",
  });
}
