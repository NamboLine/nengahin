import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { supabaseAdmin, EVIDENCE_BUCKET } from "@/lib/supabase";

export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);

    const { data: bucket, error: storageError } =
      await supabaseAdmin.storage.getBucket(EVIDENCE_BUCKET);

    if (storageError || !bucket) {
      return NextResponse.json(
        {
          status: "error",
          db: "connected",
          storage: storageError?.message ?? "bucket not found",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      status: "ok",
      db: "connected",
      storage: bucket.name,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return NextResponse.json(
      {
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}