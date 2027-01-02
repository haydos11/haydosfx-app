"use client";

import { useEffect, useState } from "react";
import type { dashboardRisk } from "@/lib/market-research/dashboard";

type Reading = ReturnType<typeof dashboardRisk>;
const labels: Record<string,string> = {
  strong_risk_on:"Strong risk-on", mild_risk_on:"Risk-on",
  strong_risk_off:"Strong risk-off", mild_risk_off:"Risk-off",
  quiet:"Muted moves", divergent:"Conflicting moves",
};
const tone = (side:string) => side.includes("risk_on") ? "text-emerald-300"
  : side.includes("risk_off") ? "text-rose-300" : "text-slate-300";
const pct = (v:number|null) => v==null ? "—" : (v>0?"+":"")+v.toFixed(2)+"%";

export default function RiskSentiment(){
  const [data,setData]=useState<Reading|null>(null);
  const [retry,setRetry]=useState(0);
  const [now,setNow]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh(){
      try {
        const res=await fetch("/api/market-sentiment/dashboard",{cache:"no-store",signal:controller.signal});
        const result:Reading=await res.json();
        if(!controller.signal.aborted) setData(result);
      } catch {
        if(!controller.signal.aborted) setData({ok:false,error:"Could not refresh risk sentiment."});
      } finally {
        if(!controller.signal.aborted){
          setNow(Date.now());
          timer=window.setTimeout(refresh,60000);
        }
      }
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer)};
  },[retry]);
  const historical=data?.ok && (data.fallback || now-Date.parse(data.ts)>45*60000);
  return <section className="min-w-0 rounded-[26px] border border-white/10 bg-[#101218] p-4 text-slate-100 sm:p-6">
    <header className="mb-5 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-2xl font-semibold tracking-tight">Risk Sentiment</h2>
      {data?.ok && <div className={historical?"text-sm text-amber-300":"text-sm text-slate-400"}>
        {historical?"Last comparable hour":"As of"} · {new Date(data.ts).toLocaleString("en-GB",{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"})} UTC
      </div>}
    </header>
    {!data ? <p role="status">Loading risk sentiment…</p> : !data.ok ?
      <div className="text-sm text-amber-200">{data.error}
        <button className="ml-3 rounded-lg bg-white/10 px-3 py-2" onClick={()=>{setData(null);setRetry(v=>v+1)}}>Retry</button>
      </div> :
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-w-0 space-y-4">
          {historical && <p className="rounded-lg bg-amber-400/10 p-3 text-sm text-amber-200">Historical reading. Recent prices do not cover enough markets for a fresh score.</p>}
          <div className="rounded-2xl border border-white/10 bg-white/[.025] p-4">
            <div className="text-xs uppercase tracking-wider text-slate-400">One-hour risk appetite</div>
            <div className={"mt-2 flex flex-wrap items-baseline justify-between gap-2 text-2xl font-semibold "+tone(data.regime)}>
              <h3>{labels[data.regime]??"Unavailable"}</h3>
              <span>{data.score}<span className="text-sm text-slate-400"> / 100</span></span>
            </div>
            <div className="relative my-4 h-2 rounded-full bg-gradient-to-r from-rose-400 via-slate-500 to-emerald-400">
              <span className="absolute top-1/2 h-4 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" style={{left:data.score+"%"}}/>
            </div>
            <p className="text-sm leading-6 text-slate-200">{data.summary}</p>
            <dl className="mt-4 space-y-2 border-t border-white/10 pt-4 text-sm text-slate-400">
              {[
                ["15-minute score change",data.change==null?"—":(data.change>0?"+":"")+data.change.toFixed(1)+" pts"],
                ["Groups leaning risk-on",data.breadth+"%"],
                ["Model weight available",data.coverage+"%"]
              ].map(([k,v])=><div key={k} className="flex justify-between gap-3"><dt>{k}</dt><dd className="text-white">{v}</dd></div>)}
            </dl>
          </div>
          {data.context.length>0 && <details className="text-sm text-slate-400">
            <summary className="cursor-pointer">Other markets · 1h moves excluded from score</summary>
            <div className="mt-2 flex flex-wrap gap-3">{data.context.map(r=><span key={r.code}>{r.code} {pct(r.hour)}</span>)}</div>
          </details>}
          <details className="text-sm leading-6 text-slate-400">
            <summary className="cursor-pointer">How the score works</summary>
            <p className="mt-2">50 is neutral. Equities carry 40%, FX 25%, volatility 20% and copper 15%. Available groups are reweighted. A rising VIX pushes the score lower. The ladder shows each market’s influence alongside its actual price changes.</p>
          </details>
        </div>
        <div className="min-w-0">
          <h3 className="mb-3 font-semibold">Risk ladder</h3>
          <div className="flex justify-between text-xs text-slate-400"><span>Defensive</span><span>Neutral</span><span>Pro-risk</span></div>
          <div className="mt-2 divide-y divide-white/10">
            {data.rows.map(r=><div key={r.code} className="py-3">
              <div className="flex items-center gap-4">
                <span className="w-16 shrink-0 text-sm font-medium">{r.code}</span>
                <div className="relative mx-1 h-2 flex-1 rounded-full bg-gradient-to-r from-rose-500/40 via-slate-500/30 to-emerald-500/40">
                  <span className="absolute left-1/2 h-2 w-px bg-white/40"/>
                  <span aria-label={r.direction.replaceAll("_"," ")} className={"absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current "+tone(r.direction)} style={{left:r.position+"%"}}/>
                </div>
                <span className="w-20 text-right text-sm tabular-nums">{pct(r.hour)} <small>1h</small></span>
              </div>
              <div className="mt-1 flex flex-wrap justify-between gap-x-2 text-xs tabular-nums text-slate-400">
                <span>15m {pct(r.latest)}</span><span>London {pct(r.london)}</span><span>Session {pct(r.session)}</span>
              </div>
            </div>)}
          </div>
        </div>
      </div>}
  </section>
}
