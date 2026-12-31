import { NextRequest, NextResponse } from "next/server";
import { postDigestToDiscord } from "@/lib/cot/digest";
import { requireAdminUser } from "@/lib/admin/require-admin";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    await requireAdminUser();

    const body = await req.json().catch(() => ({}));
    const analysisDate =
      typeof body?.analysisDate === "string" && body.analysisDate.trim()
        ? body.analysisDate.trim()
        : undefined;
    const reviewedText = body?.reviewedText;
    if (!analysisDate || typeof reviewedText !== "string" || !reviewedText.trim()) {
      return NextResponse.json({ok:false,error:"Load and review the draft first."},{status:400});
    }

    const row = await postDigestToDiscord({
      analysisDate,
      reviewedText,
    });

    return NextResponse.json({
      ok: true,
      row,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : typeof err === "string" ? err : "Unknown error";

    return NextResponse.json(
      { ok: false, error: message },
      { status: 200 }
    );
  }
}