import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { unstable_cache } from "next/cache";

export const assets = [
  ["SPX","index","^GSPC"],["NDX","index","^NDX"],["GER40","index","^GDAXI"],
  ["FRA40","index","^FCHI"],["UK100","index","^FTSE"],["JP225","index","^N225"],
  ["AUS200","index","^AXJO"],["VIX","vol","^VIX"],["US10Y","yield","^TNX"],
  ["US3M","yield","^IRX"],["TLT","bond","TLT"],["COPPER","commodity","HG=F"],
  ["WTI","commodity","CL=F"],["XAUUSD","commodity","MT5"],["AUDJPY","fx","MT5"],
  ["EURCHF","fx","MT5"],["USDJPY","fx","MT5"]
];
export type Bar={ms:number;date:string;price:number;interval?:number};
type Chart={timestamp?:number[];meta?:{exchangeTimezoneName?:string};indicators?:{quote?:{close?:(number|null)[]}[]}};
const read=unstable_cache(async(code:string,symbol:string,daily:boolean):Promise<Bar[]>=>{
  if(symbol==="MT5"){
    const {data,error}=await getSupabaseAdmin().from("fx_candles").select("time,close")
      .eq("symbol",code).eq("timeframe",daily?"D1":"M5").order("time",{ascending:false}).limit(daily?800:900);
    if(error) throw error;
    // Broker wall clock stored as UTC. D1 uses the trading date without shifting.
    const eastern=new Intl.DateTimeFormat("en-GB",{timeZone:"America/New_York",hour:"2-digit",hourCycle:"h23"});
    return (data??[]).flatMap(row=>{
      const raw=Date.parse(row.time), price=Number(row.close);
      if(!Number.isFinite(raw)||!(price>0)) return [];
      const offset=(raw/3600000%24-Number(eastern.format(raw))+24)%24;
      const ms=daily?raw:raw-(7-Math.floor(offset+0.0001))*3600000;
      return [{ms,date:new Date(ms).toISOString().slice(0,10),price}];
    }).reverse();
  }
  const query=daily?"range=2y&interval=1d":"range=5d&interval=5m";
  // Futures sometimes omit five-minute bars. Keep the same contract and
  // preserve actual timestamps when falling back to a coarser interval.
  const requests = !daily && symbol.endsWith("=F")
    ? [query,"range=1mo&interval=30m"] : [query];
  const deadline=Date.now()+12500;
  for(const params of requests) for(const host of ["query1","query2"]){
    if(Date.now()>=deadline) break;
    try{
      const res=await fetch("https://"+host+".finance.yahoo.com/v8/finance/chart/"+encodeURIComponent(symbol).replace("%3D","=")+"?"+params,
        {cache:"no-store",headers:{"User-Agent":"Mozilla/5.0"},signal:AbortSignal.timeout(3000)});
      if(!res.ok) continue;
      const chart:Chart=(await res.json()).chart?.result?.[0];
      const fmt=new Intl.DateTimeFormat("sv-SE",{timeZone:chart.meta?.exchangeTimezoneName||"UTC"});
      const bars=(chart.timestamp??[]).flatMap((ts,i)=>{
        const price=chart.indicators?.quote?.[0]?.close?.[i];
        return price!=null && Number.isFinite(price) && price>0?[{ms:ts*1000,date:fmt.format(ts*1000),price,interval:params.endsWith("30m")?30:5}]:[];
      });
      if(bars.length) return bars;
    }catch{continue;}
  }
  throw new Error("No bars for "+code);
},["admin-market-bars-v1"],{revalidate:300});
export async function loadBars(daily:boolean,selection=assets){
  return Promise.all(selection.map(async ([code,kind,symbol])=>{
    const bars=await read(code,symbol,daily).catch(()=>[] as Bar[]);
    return {code,kind,symbol,bars};
  }));
}
