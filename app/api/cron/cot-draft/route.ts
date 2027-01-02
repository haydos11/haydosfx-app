import { NextRequest, NextResponse } from "next/server";
import { POST as analyze } from "@/app/api/news/analyze/route";
import { postDigestToDiscord, generateDigest, getCompletedAnalysesForDate, getDigestRow } from "@/lib/cot/digest";
import { readSnapshot } from "@/lib/cot/read-snapshot";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { currencies, contracts, readyWeek, missingCodes } from "@/lib/cot/weekly-plan";
import { buildFxScores, buildSyntheticUsdScore, rankCurrencyScores, buildTopPairIdeas,
  buildSnapshotAnalysisInput, buildLeanPrompt } from "@/lib/cot/weekly-input";

export const runtime = "nodejs";
export const maxDuration = 150;

// Only the authenticated scheduler can publish the latest complete report.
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
    if(step==="status"&&params.get("check")==="strength"){
      const {strengthView}=await import("@/lib/cot/fx-comparison");
      const windows=(["prior","week","month"] as const).map(key=>{
        const view=strengthView(rows,key);
        return {key,from:view.first?.from,to:view.first?.to,matched:view.matched,count:view.lines.length};
      });
      return NextResponse.json({date,windows});
    }
    const basket=rows.find(r=>r.code==="USD" && r.date===date);
    const fx = rows.filter(row => currencies.includes(row.code));
    if (!readyWeek(fx,date,Date.now()))
      return NextResponse.json({ok:step==="status",date,waiting:true},{status:step==="status"?200:409});
    const [existing,completed] = await Promise.all([getDigestRow(date),getCompletedAnalysesForDate(date)]);
    const missing = missingCodes(completed.filter(r => r.source === "cot_weekly_cron"));
    const done = !!existing?.posted_to_discord_at || date <= "2026-12-28";
    if (step==="status" || done)
      return NextResponse.json({ok:true,date,missing,done,waiting:false});
    if (step==="digest") {
      if (missing.length || completed.filter(r=>currencies.includes(r.asset_code)).length !== currencies.length)
        return NextResponse.json({ok:false,missing,review:true},{status:409});
      const {row} = await generateDigest({analysisDate:date,weeklyCodes:currencies,periodRows:fx,basket});
      if (row.status !== "completed" || !row.digest_text?.trim() || !row.discord_text?.trim())
        throw new Error("Incomplete draft");
      await postDigestToDiscord({analysisDate:date,reviewedText:row.discord_text});
      return NextResponse.json({ok:true,date,done:true});
    }
    if (!missing.includes(step)) return NextResponse.json({ok:true,cached:true});
    // A projected release later than our first successful import can't be a release price.
    const db = getSupabaseAdmin();
    const [seen, pricing, previous] = await Promise.all([
      db.from("cot_sync_runs").select("finished_at").eq("status","success")
        .eq("latest_report_date_seen",date).order("finished_at",{ascending:true}).limit(1),
      db.from("cot_snapshot_serving").select("market_code,report_date,release_date,release_price_date,report_price_date")
        .in("market_code",contracts).eq("report_date",date),
      db.from("cot_reports").select("report_date").eq("market_code","6E").lt("report_date",date)
        .order("report_date",{ascending:false}).limit(1)
    ]);
    if (seen.error || pricing.error || previous.error) throw new Error("Date verification failed");
    const firstSeen = String(seen.data?.[0]?.finished_at ?? "").slice(0,10);
    const prev = String(previous.data?.[0]?.report_date ?? "");
    if (!prev || fx.some(r=>r.periods?.report?.from!==prev)) throw new Error("Uneven FX coverage");
    const priceOK = !!firstSeen && pricing.data?.length===7 && pricing.data.every(
      x => x.release_date===firstSeen && x.release_price_date===firstSeen && x.report_price_date===date
    ) && fx.every(r=>[r.reportPrice,r.releasePrice,r.movePct].every(Number.isFinite));
    if (!priceOK) for (const r of fx) {
      r.movePct = r.releasePrice = r.reportPrice = null;
      r.priceDirection = r.reaction = null;
    }
    // Flow scoring is neutral when not all peers have comparable values.
    const scores = buildFxScores(fx);
    const usd = buildSyntheticUsdScore(scores,basket);
    const ranked = rankCurrencyScores(usd ? [...scores,usd] : scores);
    const input = buildSnapshotAnalysisInput(fx.find(r=>r.code===step)!,basket?[...fx,basket]:fx,"1y",ranked,buildTopPairIdeas(ranked),usd);
    const response = await analyze(new NextRequest("https://internal.invalid/api/news/analyze",{
      method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+secret},
      body:JSON.stringify({click:true,force:false,noStyle:true,asset:input.asset,
        code:step,latestDate:date,inputSnapshot:input,testPrompt:buildLeanPrompt(input) + "\n" +
          "Prior report as of " + prev + ". Seven-day change uses the exact prior-week snapshot only. " +
          (priceOK ? "Use daily prices as proxies only." : "Price timing is unverified. State that reaction is unavailable. Do not claim confirmation or a fade.")})
    }));
    const result = await response.json();
    if (String(result?.error).includes("credit_balance_exhausted"))
      return NextResponse.json({ok:false,billing:true});
    if (!response.ok || !result?.ok || result.warning || !result.text?.trim())
      throw new Error("Incomplete analysis");
    return NextResponse.json({ok:true,date,code:step,cached:!!result.cached});
  } catch {
    console.error("COT draft step failed",step);
    return NextResponse.json({ok:false,step},{status:503});
  }
}

