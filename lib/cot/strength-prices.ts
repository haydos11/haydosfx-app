import type {getSupabaseAdmin} from "@/lib/supabase/admin";
import {PAIRS} from "../fx/intraday-strength";
import type {Close} from "./fx-comparison";

// Both MT5 indexes start with symbol. Supplying the full pair list makes this
// an exact lookup on (symbol, timeframe, time), even on a cold database.
export async function strengthPrices(db:ReturnType<typeof getSupabaseAdmin>,days:Set<string>):Promise<Close[]>{
  const dates=[...days].map(d=>d+"T00:00:00Z");
  const expected=dates.length*PAIRS.length;
  for(let attempt=0;attempt<2;attempt++){
    try{
      const {data,error}=await db.from("fx_candles").select("symbol,time,close")
        .in("symbol",[...PAIRS]).eq("timeframe","D1").in("time",dates).eq("source","mt5")
        .abortSignal(AbortSignal.timeout(5000));
      if(error||!data)throw Error("MT5 daily lookup failed");
      if(data.length===expected||attempt===1){
        return data.map(p=>({date:String(p.time).slice(0,10),symbol:p.symbol,price:Number(p.close)}));
      }
    }catch(error){
      if(attempt===1)throw error;
    }
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  throw Error("MT5 daily lookup failed");
}
