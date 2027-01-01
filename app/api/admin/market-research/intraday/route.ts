import { getAccessState } from "@/lib/auth/access";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { loadBars } from "@/lib/market-research/feeds";
import { lab } from "@/lib/market-research/intraday";
import { buildStrength,fetchFxPairCandles,summarizeIntradayCurrencyFlows,PAIRS } from "@/lib/fx/intraday-strength";
import { unstable_cache } from "next/cache";

const flows=unstable_cache(async()=>{
  const db=getSupabaseAdmin();
  async function aligned(tf:"M5"|"H1"){
    const rows=await fetchFxPairCandles(db,tf,30);
    const counts=new Map<string,number>();
    for(const id of PAIRS) for(const row of rows[id]??[]) counts.set(row.time,(counts.get(row.time)??0)+1);
    for(const id of PAIRS) rows[id]=rows[id]?.filter(r=>counts.get(r.time)===PAIRS.length);
    return buildStrength(rows);
  }
  return Promise.all([aligned("M5"),aligned("H1")]);
},["lab-aligned-flows-v1"],{revalidate:300});

export async function GET(){
  if(!(await getAccessState()).isAdmin) return Response.json({ok:false,error:"Admin required"},{status:403});
  const [series,fx]=await Promise.all([loadBars(false),flows().catch(()=>null)]);
  const result=lab(series,Date.now());
  if(!result.interpretation||!result.snapshot) return Response.json(result);
  const last=series.find(s=>s.code==="AUDJPY")?.bars.at(-1);
  const synced=fx&&last&&Math.abs(last.ms-Date.parse(result.snapshot.ts))<1800000&&
    fx.every(points=>points.length>=12)&&
    Math.abs(Date.parse(fx[0].at(-1)!.time)-last.ms-2.5*3600000)<2200000&&
    Math.abs(Date.parse(fx[1].at(-1)!.time)-Date.parse(fx[0].at(-1)!.time))<3600000;
  const currencyFlowSummary=synced&&fx?summarizeIntradayCurrencyFlows(...fx):null;
  if(!currencyFlowSummary) result.interpretation.diagnostics.feedIssues.push("FX flow comparison unavailable or out of sync");
  return Response.json({...result,interpretation:{...result.interpretation,currencyFlowSummary}});
}
