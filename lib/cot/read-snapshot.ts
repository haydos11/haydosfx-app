import {attachStrength,fxCodes} from "./fx-comparison";
import {basketReaction,contributions,type TestSnapshotRow} from "./weekly-input";
import { comparisons, historyPoint, shift, publication } from "./periods";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { MARKETS, type MarketInfo } from "@/lib/cot/markets";

type SnapshotRow = {
  market_code: string;
  market_name: string;
  report_date: string;
  report_price_date:string|null;
  release_price_date:string|null;
  category: string | null;

  long_pct: number | null;
  prev_long_pct: number | null;
  short_pct: number | null;
  prev_short_pct: number | null;

  net_noncommercial: number | null;
  prev_net_noncommercial: number | null;
  d_net_noncommercial: number | null;
  change_pct: number | null;
  net_noncommercial_pct_oi: number | null;

  usd_signed_exposure: number | null;
  prev_usd_signed_exposure: number | null;

  position_bias: string | null;
  position_trend: string | null;

  report_price: number | null;
  release_price: number | null;
  reaction_move_pct: number | null;
  reaction_direction: string | null;
  reaction_type: string | null;
};

type GroupName = MarketInfo["group"] | "OTHER";

const MARKET_KEY_TO_DB_CODE: Record<string, string> = {
  eur: "6E",
  jpy: "6J",
  gbp: "6B",
  aud: "6A",
  nzd: "6N",
  cad: "6C",
  chf: "6S",
  mxn: "6M",

  gold: "GC",
  silver: "SI",
  copper: "HG",

  wti: "CL",
  brent: "BRN",
  rbob: "RB",
  ng: "NG",

  corn: "ZC",
  wheat: "ZW",
  soy: "ZS",
  sugar11: "SB",
  coffee: "KC",
  cocoa: "CC",
  lc: "LE",
  lh: "HE",

  spx: "SPX",
  ndx: "NDX",
  djia: "DJI",
  btc: "BTC",
};

const META_BY_DB_CODE = new Map(
  MARKETS.map((m) => [MARKET_KEY_TO_DB_CODE[m.key], m] as const).filter(
    (entry): entry is [string, MarketInfo] => Boolean(entry[0])
  )
);

function fallbackGroup(category: string | null): GroupName {
  const c = (category ?? "").toUpperCase();
  if (c === "FX") return "FX";
  if (c === "ENERGY") return "ENERGY";
  if (c === "INDEX") return "INDEX";
  if (c === "METALS") return "METALS";
  if (c === "AGRI") return "AGRI";
  if (c === "RATES") return "RATES";
  if (c === "CRYPTO") return "CRYPTO";
  return "OTHER";
}

function normalizeBias(
  v: string | null | undefined
): "bullish" | "bearish" | "neutral" | null {
  if (!v) return null;
  if (/bullish/i.test(v)) return "bullish";
  if (/bearish/i.test(v)) return "bearish";
  if (/neutral/i.test(v)) return "neutral";
  return null;
}

function positioningSentiment(
  trend: string | null,
  bias: string | null,
  reportChange: number | null
): string | null {
  if (trend) {
    if (/increasing bullish/i.test(trend)) return "Increasing Bullish";
    if (/less bullish/i.test(trend)) return "Less Bullish";
    if (/increasing bearish/i.test(trend)) return "Increasing Bearish";
    if (/less bearish/i.test(trend)) return "Less Bearish";
    if (/flat/i.test(trend) && /bullish/i.test(bias ?? "")) return "Flat Bullish";
    if (/flat/i.test(trend) && /bearish/i.test(bias ?? "")) return "Flat Bearish";
  }

  const normalized = normalizeBias(bias);
  if (!normalized) return null;

  if (reportChange == null || reportChange === 0) {
    if (normalized === "bullish") return "Flat Bullish";
    if (normalized === "bearish") return "Flat Bearish";
    return "Neutral";
  }

  if (normalized === "bullish") {
    return reportChange > 0 ? "Increasing Bullish" : "Less Bullish";
  }

  if (normalized === "bearish") {
    return reportChange < 0 ? "Increasing Bearish" : "Less Bearish";
  }

  return "Neutral";
}

function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function readSnapshot() {
    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase
      .from("cot_snapshot_serving")
      .select(`
        market_code,
        market_name,
        report_date,report_price_date,release_price_date,
        category,
        long_pct,
        prev_long_pct,
        short_pct,
        prev_short_pct,
        net_noncommercial,
        prev_net_noncommercial,
        d_net_noncommercial,
        change_pct,
        net_noncommercial_pct_oi,
        usd_signed_exposure,
        prev_usd_signed_exposure,
        position_bias,
        position_trend,
        report_price,
        release_price,
        reaction_move_pct,
        reaction_direction,
        reaction_type
      `)
      .order("market_code", { ascending: true });

    if (error) throw new Error(error.message);

    const snapshot = (data ?? []) as SnapshotRow[];
    const end = snapshot.map(r=>r.report_date).sort().at(-1);
    if (!end) throw new Error("No COT snapshots available");
    const history = await supabase.from("cot_market_history_serving")
      .select("market_code,report_date,net_noncommercial,long_noncommercial,short_noncommercial,oi_total,usd_signed_exposure")
      .gte("report_date",shift(end,-35)).lte("report_date",end);
    if(history.error) throw new Error(history.error.message);
    const rows:TestSnapshotRow[] = snapshot.map((r) => {
      const periods = comparisons((history.data??[]).filter(h=>h.market_code===r.market_code).map(historyPoint)).get(r.report_date);
      const matched = r.report_price_date===r.report_date && r.release_price_date===publication(r.report_date);
      if(!matched) {
        r.release_price=null; r.reaction_move_pct=null; r.reaction_direction=null; r.reaction_type=null;
      }
      const market = META_BY_DB_CODE.get(r.market_code);
      const group = market?.group ?? fallbackGroup(r.category);
      const finalBias = normalizeBias(r.position_bias);

      return {
        market_code: r.market_code,
        key: market?.key ?? r.market_code.toLowerCase(),
        code: market?.code ?? r.market_code,
        name: market?.name ?? r.market_name,
        group,
        category: r.category,
        date: r.report_date,

        longPct: toNum(r.long_pct),
        prevLongPct: toNum(r.prev_long_pct),
        shortPct: toNum(r.short_pct),
        prevShortPct: toNum(r.prev_short_pct),

        marketBias: finalBias,
        sentiment: positioningSentiment(
          r.position_trend,
          finalBias,
          toNum(r.d_net_noncommercial)
        ),

        netContracts: toNum(r.net_noncommercial),
        prevNet: toNum(r.prev_net_noncommercial),
        changePct: toNum(r.change_pct),
        periods,
        reportChange: periods?.report?.net ?? null,
        weeklyChange: periods?.week?.net ?? null,
        netPctOi: toNum(r.net_noncommercial_pct_oi),

        usdDirectional: toNum(r.usd_signed_exposure),
        prevUsdDirectional: toNum(r.prev_usd_signed_exposure),

        bias: finalBias,
        reportPrice: toNum(r.report_price),
        releasePrice: toNum(r.release_price),
        movePct: toNum(r.reaction_move_pct),
        priceDirection: r.reaction_direction,
        reaction: r.reaction_type,
      };
    });

    const latestDate =
      rows
        .map((r) => r.date)
        .filter(Boolean)
        .sort()
        .at(-1) ?? null;

    const fxDate=rows.find(r=>r.code==="EUR")?.date;
    if(fxDate && contributions(rows,fxDate).length===7){
      const result=await supabase.from("cot_usd_basket_history_serving")
        .select("report_date,release_date,report_price,release_price,reaction_move_pct,position_trend,position_bias,long_noncommercial,short_noncommercial,net_noncommercial,oi_total,usd_signed_exposure")
        .gte("report_date",shift(fxDate,-35)).lte("report_date",fxDate).order("report_date");
      if(result.error)throw Error(result.error.message);
      const history=result.data??[], last=history.at(-1), prev=history.at(-2);
      if(last?.report_date===fxDate){
        const periods=comparisons(history.map(historyPoint)).get(fxDate);
        const prior=periods?.report;
        const legs=contributions(rows,fxDate,prior?.from);
        const bias=normalizeBias(last.position_bias);
        const pct=(l:number,s:number)=>l+s>0?100*l/(l+s):null;
        const move=last.release_date===publication(fxDate)?toNum(last.reaction_move_pct):null;
        const reaction=basketReaction(prior?.usd,move);
        const lp=pct(Number(last.long_noncommercial),Number(last.short_noncommercial));
        const pl=pct(Number(prev?.long_noncommercial),Number(prev?.short_noncommercial));
        const basket:TestSnapshotRow={
          code:"USD",key:"usd",market_code:"USD",name:"US Dollar (Inferred Basket)",group:"FX",category:"FX",
          date:fxDate,marketBias:bias,bias,sentiment:positioningSentiment(last.position_trend,bias,prior?.usd??null),
          longPct:lp,shortPct:lp==null?null:100-lp,prevLongPct:pl,prevShortPct:pl==null?null:100-pl,
          netContracts:toNum(last.net_noncommercial),prevNet:toNum(prev?.net_noncommercial),netPctOi:null,
          periods,reportChange:prior?.net??null,weeklyChange:periods?.week?.net??null,changePct:prior?.netPct??null,
          usdDirectional:toNum(last.usd_signed_exposure),prevUsdDirectional:toNum(prev?.usd_signed_exposure),
          reportPrice:toNum(last.report_price),releasePrice:move==null?null:toNum(last.release_price),
          movePct:move,priceDirection:move==null?null:Math.abs(move)<.05?"flat":move>0?"up":"down",
          reaction,contributions:legs
        };
        rows.unshift(basket);
      }
    }
    if(fxDate){
      const week=shift(fxDate,-7),month=shift(fxDate,-28);
      const days=new Set([fxDate,week,month]);
      for(const r of rows)if(r.date===fxDate&&fxCodes.includes(r.code)&&r.periods?.report)days.add(r.periods.report.from);
      try{
        const daily=await supabase.from("fx_candles").select("symbol,time,close")
          .eq("timeframe","D1").eq("source","mt5").in("time",[...days].map(d=>d+"T00:00:00Z"))
          .abortSignal(AbortSignal.timeout(5000));
        if(daily.error)throw Error("Daily closes unavailable");
        attachStrength(rows,history.data??[],(daily.data??[]).map(p=>({
          date:String(p.time).slice(0,10),symbol:p.symbol,price:Number(p.close)
        })),fxDate,week,month);
      }catch{console.warn("COT strength unavailable for",fxDate)}
    }
    return {rows,latestDate};
}

