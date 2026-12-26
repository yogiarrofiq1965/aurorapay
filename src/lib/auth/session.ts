import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { User } from "@supabase/supabase-js";

export interface AuthenticatedSession {
  user: User;
  accessToken: string;
}

export async function authenticateBearerUser(
  req: NextRequest
): Promise<AuthenticatedSession | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) {
    return null;
  }

  const accessToken = authHeader.slice(7).trim();
  if (!accessToken) {
    return null;
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.auth.getUser(accessToken);
    if (error || !data.user) {
      return null;
    }
    return { user: data.user, accessToken };
  } catch {
    return null;
  }
}
