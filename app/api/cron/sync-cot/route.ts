import { NextRequest, NextResponse } from "next/server";
import { syncCotReports } from "@/lib/cot/pipeline/sync";
import { syncCotMarketPrices } from "@/lib/cot/pipeline/sync-market-prices";

export const runtime = "nodejs";
export const maxDuration = 300;

function isAuthorized(req: NextRequest): boolean {
  const authHeader = req.headers.get("authorization");
  if (process.env.CRON_SECRET && authHeader === `Bearer ${process.env.CRON_SECRET}`) return true;

  const url = new URL(req.url);
  const key = url.searchParams.get("key");
  return !!process.env.CRON_SECRET && key === process.env.CRON_SECRET;
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 }
    );
  }

  try {
    if (req.nextUrl.searchParams.get("mode")==="prices-only") {
      const history=req.nextUrl.searchParams.get("history")==="five-years";
      if(history && req.headers.get("authorization")!=="Bearer "+process.env.CRON_SECRET)
        return NextResponse.json({ok:false},{status:401});
      const prices=await syncCotMarketPrices(history?"five-years":"recent");
      return NextResponse.json({ok:prices.ok,prices});
    }
    console.log("=== CRON START ===");

    const cotResult = await syncCotReports("cron");
    console.log("[cron] COT sync complete", cotResult);

    const priceResult = await syncCotMarketPrices("recent");
    console.log("[cron] Price sync complete", priceResult);

    return NextResponse.json({
      ok: priceResult.ok,
      cot: cotResult,
      prices: priceResult,
    });
  } catch (error) {
    console.error("[cron/sync-cot] fatal:", error);

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
