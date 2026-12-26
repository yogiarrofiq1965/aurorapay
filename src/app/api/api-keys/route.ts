import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateBearerUser } from "@/lib/auth/session";
import { generateRawApiKey } from "@/lib/auth/api-key";
import { createAdminClient } from "@/lib/supabase/admin";

const createApiKeySchema = z.object({
  name: z.string().trim().min(2, "Nama API Key minimal 2 karakter").max(60),
});

export async function GET(req: NextRequest) {
  const session = await authenticateBearerUser(req);
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("api_keys")
    .select("id, user_id, name, key_prefix, is_active, last_used_at, created_at")
    .eq("user_id", session.user.id)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ data });
}

export async function POST(req: NextRequest) {
  const session = await authenticateBearerUser(req);
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createApiKeySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Nama tidak valid." },
      { status: 400 }
    );
  }

  const { rawKey, keyPrefix, keyHash } = generateRawApiKey();
  const admin = createAdminClient();

  const { data, error } = await admin
    .from("api_keys")
    .insert({
      user_id: session.user.id,
      name: parsed.data.name,
      key_prefix: keyPrefix,
      key_hash: keyHash,
      is_active: true,
    })
    .select("id, user_id, name, key_prefix, is_active, last_used_at, created_at")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await admin.from("audit_logs").insert({
    user_id: session.user.id,
    action: "API_KEY_CREATED",
    payload: { api_key_id: data.id, name: data.name, key_prefix: data.key_prefix },
  });

  // Return rawKey ONCE only upon creation
  return NextResponse.json(
    {
      data,
      secret_key: rawKey,
    },
    { status: 201 }
  );
}

export async function DELETE(req: NextRequest) {
  const session = await authenticateBearerUser(req);
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "Parameter id wajib diisi." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("api_keys")
    .update({ is_active: false })
    .eq("id", id)
    .eq("user_id", session.user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await admin.from("audit_logs").insert({
    user_id: session.user.id,
    action: "API_KEY_REVOKED",
    payload: { api_key_id: id },
  });

  return NextResponse.json({ ok: true });
}
