import { NextRequest, NextResponse } from "next/server";
import { POST as analyze } from "@/app/api/news/analyze/route";
import { generateDigest, getCompletedAnalysesForDate, getDigestRow } from "@/lib/cot/digest";
import { readSnapshot } from "@/lib/cot/read-snapshot";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { currencies, contracts, readyWeek, missingCodes } from "@/lib/cot/weekly-plan";
import { buildFxScores, buildSyntheticUsdScore, rankCurrencyScores, buildTopPairIdeas,
  buildSnapshotAnalysisInput, buildLeanPrompt } from "@/lib/cot/weekly-input";

export const runtime = "nodejs";
export const maxDuration = 150;

// The scheduler can request a fixed currency or a review draft, never a prompt or a webhook.
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== "Bearer " + secret)
    return new NextResponse(null, {status:401});
  const params = req.nextUrl.searchParams;
  const step = params.get("step") ?? "";
  if (!["status","digest",...currencies].includes(step))
    return new NextResponse(null,{status:400});
  try {
    const { data, error } = await getSupabaseAdmin().from("cot_reports")
      .select("report_date").in("market_code",contracts)
      .order("report_date",{ascending:false}).limit(1);
    if (error || !data?.[0]?.report_date) throw new Error("Missing raw reports");
    const date = String(data[0].report_date);
    if (step !== "status" && params.get("date") !== date)
      return NextResponse.json({ok:false,changed:true},{status:409});
    const { rows } = await readSnapshot();
    const fx = rows.filter(row => currencies.includes(row.code));
    if (!readyWeek(fx,date,Date.now()))
      return NextResponse.json({ok:step==="status",date,waiting:true},{status:step==="status"?200:409});
    const [existing,completed] = await Promise.all([getDigestRow(date),getCompletedAnalysesForDate(date)]);
    const missing = missingCodes(completed);
    const done = !!existing?.posted_to_discord_at ||
      (!missing.length && existing?.status === "completed" && !!existing.digest_text?.trim() &&
      existing.source_row_count === currencies.length);
    if (step==="status" || done)
      return NextResponse.json({ok:true,date,missing,done,waiting:false});
    if (step==="digest") {
      if (missing.length || completed.length !== currencies.length)
        return NextResponse.json({ok:false,missing,review:true},{status:409});
      const {row} = await generateDigest({analysisDate:date});
      if (row.status !== "completed" || !row.digest_text?.trim() || !row.discord_text?.trim())
        throw new Error("Incomplete draft");
      return NextResponse.json({ok:true,date,done:true});
    }
    if (!missing.includes(step)) return NextResponse.json({ok:true,cached:true});
    const scores = buildFxScores(fx);
    const usd = buildSyntheticUsdScore(scores);
    const ranked = rankCurrencyScores(usd ? [...scores,usd] : scores);
    const input = buildSnapshotAnalysisInput(fx.find(r=>r.code===step)!,fx,"1y",ranked,buildTopPairIdeas(ranked),usd);
    const response = await analyze(new NextRequest("https://internal.invalid/api/news/analyze",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({click:true,force:false,noStyle:true,asset:input.asset,
        code:step,latestDate:date,inputSnapshot:input,testPrompt:buildLeanPrompt(input)})
    }));
    const result = await response.json();
    if (!response.ok || !result?.ok || result.warning || !result.text?.trim())
      throw new Error("Incomplete analysis");
    return NextResponse.json({ok:true,date,code:step,cached:!!result.cached});
  } catch {
    console.error("COT draft step failed",step);
    return NextResponse.json({ok:false,step},{status:503});
  }
}
