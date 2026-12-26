import crypto from "crypto";
import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export interface ApiKeyAuthResult {
  id: string;
  userId: string;
  keyPrefix: string;
  name: string;
}

export function hashApiKey(rawKey: string): string {
  const pepper = process.env.API_KEY_PEPPER ?? "";
  return crypto
    .createHash("sha256")
    .update(`${pepper}:${rawKey}`)
    .digest("hex");
}

export function generateRawApiKey(): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const randomPart = crypto.randomBytes(24).toString("base64url");
  const rawKey = `ap_live_${randomPart}`;
  const keyPrefix = rawKey.slice(0, 16);
  const keyHash = hashApiKey(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

export async function authenticateApiKey(
  req: NextRequest
): Promise<ApiKeyAuthResult | null> {
  const authHeader = req.headers.get("authorization");
  const xApiKey = req.headers.get("x-api-key");

  let rawKey: string | null = null;
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    rawKey = authHeader.slice(7).trim();
  } else if (xApiKey) {
    rawKey = xApiKey.trim();
  }

  if (!rawKey || rawKey.length < 12) {
    return null;
  }

  const keyHash = hashApiKey(rawKey);
  const admin = createAdminClient();

  const { data, error } = await admin
    .from("api_keys")
    .select("id, user_id, key_prefix, name, is_active")
    .eq("key_hash", keyHash)
    .eq("is_active", true)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  // Fire-and-forget update of last_used_at
  void admin
    .from("api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id);

  return {
    id: data.id,
    userId: data.user_id,
    keyPrefix: data.key_prefix,
    name: data.name,
  };
}
