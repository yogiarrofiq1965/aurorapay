import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateBearerUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPayoutProviderMode, isXenditConfigured } from "@/lib/providers/payout-provider";

const updateProfileSchema = z.object({
  full_name: z.string().trim().min(1).max(120).optional(),
  theme_pref: z.enum(["light", "dark", "system"]).optional(),
  qris_merchant_name: z.string().trim().min(2).max(120).optional(),
  qris_image_path: z.string().trim().nullable().optional(),
});

export async function GET(req: NextRequest) {
  const session = await authenticateBearerUser(req);
  if (!session) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "Sesi tidak valid." },
      { status: 401 }
    );
  }

  const admin = createAdminClient();
  const { data: existingProfile, error } = await admin
    .from("profiles")
    .select(
      "id, email, full_name, theme_pref, qris_merchant_name, qris_image_path, pin_hash, pin_locked_until, created_at"
    )
    .eq("id", session.user.id)
    .maybeSingle();

  let profile = existingProfile;

  // Auto-provision profile & wallet if user signed up before trigger was installed
  if (!profile && !error) {
    const email = session.user.email || "";
    const meta = (session.user.user_metadata ?? {}) as Record<string, string | undefined>;
    const fallbackName =
      meta.full_name || meta.name || email.split("@")[0] || "AuroraPay Merchant";

    const { data: created, error: createErr } = await admin
      .from("profiles")
      .upsert(
        {
          id: session.user.id,
          email,
          full_name: fallbackName,
          qris_merchant_name: fallbackName,
        },
        { onConflict: "id" }
      )
      .select(
        "id, email, full_name, theme_pref, qris_merchant_name, qris_image_path, pin_hash, pin_locked_until, created_at"
      )
      .single();

    if (createErr) {
      return NextResponse.json(
        { error: "PROVISION_FAILED", message: createErr.message },
        { status: 500 }
      );
    }

    await admin
      .from("wallets")
      .upsert(
        { user_id: session.user.id, pending_balance: 0, available_balance: 0, locked_balance: 0 },
        { onConflict: "user_id", ignoreDuplicates: true }
      );

    profile = created;
  }

  if (error || !profile) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: "Profil tidak ditemukan." },
      { status: 404 }
    );
  }

  // Ensure wallet row always exists
  await admin
    .from("wallets")
    .upsert(
      { user_id: session.user.id, pending_balance: 0, available_balance: 0, locked_balance: 0 },
      { onConflict: "user_id", ignoreDuplicates: true }
    );

  const mode = getPayoutProviderMode();
  const providerName =
    mode === "mock" ? "mock" : isXenditConfigured() ? "xendit" : "generic";

  // Never send pin_hash back to client! Only expose boolean has_pin and lock timestamp.
  return NextResponse.json({
    data: {
      id: profile.id,
      email: profile.email,
      full_name: profile.full_name,
      theme_pref: profile.theme_pref,
      qris_merchant_name: profile.qris_merchant_name,
      qris_image_path: profile.qris_image_path,
      has_pin: Boolean(profile.pin_hash),
      pin_locked_until: profile.pin_locked_until,
      created_at: profile.created_at,
      payout_provider_mode: mode,
      payout_provider_name: providerName,
    },
  });
}

export async function PATCH(req: NextRequest) {
  const session = await authenticateBearerUser(req);
  if (!session) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "Sesi tidak valid." },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Input tidak valid." },
      { status: 400 }
    );
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.full_name !== undefined) updates.full_name = parsed.data.full_name;
  if (parsed.data.theme_pref !== undefined) updates.theme_pref = parsed.data.theme_pref;
  if (parsed.data.qris_merchant_name !== undefined) {
    updates.qris_merchant_name = parsed.data.qris_merchant_name;
  }
  if (parsed.data.qris_image_path !== undefined) {
    updates.qris_image_path = parsed.data.qris_image_path;
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("profiles")
    .update(updates)
    .eq("id", session.user.id)
    .select(
      "id, email, full_name, theme_pref, qris_merchant_name, qris_image_path, pin_hash, pin_locked_until, created_at"
    )
    .single();

  if (error) {
    return NextResponse.json(
      { error: "UPDATE_FAILED", message: error.message },
      { status: 400 }
    );
  }

  return NextResponse.json({
    data: {
      id: data.id,
      email: data.email,
      full_name: data.full_name,
      theme_pref: data.theme_pref,
      qris_merchant_name: data.qris_merchant_name,
      qris_image_path: data.qris_image_path,
      has_pin: Boolean(data.pin_hash),
      pin_locked_until: data.pin_locked_until,
      created_at: data.created_at,
    },
  });
}
