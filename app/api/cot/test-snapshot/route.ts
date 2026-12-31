import { NextResponse } from "next/server";
import { readSnapshot } from "@/lib/cot/read-snapshot";
import { requireApiPremium } from "@/lib/auth/require-api-premium";

export async function GET(request: Request) {
  try {
    const adminToken = process.env.ANALYSIS_ADMIN_TOKEN;
    const providedToken = request.headers.get("x-analysis-token");

    const isInternalAdminCall =
      Boolean(adminToken) && providedToken === adminToken;

    if (!isInternalAdminCall) {
      const gate = await requireApiPremium();
      if (!gate.ok) return gate.response;
    }

    const { rows, latestDate } = await readSnapshot();
    return NextResponse.json({
      updated: new Date().toISOString(),
      date: latestDate,
      count: rows.length,
      rows,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return new NextResponse(message, { status: 500 });
  }
}