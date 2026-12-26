import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "CRON_SECRET tidak valid." },
      { status: 401 }
    );
  }

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("run_due_settlements_wib", {
    p_batch_limit: 200,
  });

  if (error) {
    return NextResponse.json(
      { error: "SETTLEMENT_FAILED", message: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    settlement: data,
  });
}
