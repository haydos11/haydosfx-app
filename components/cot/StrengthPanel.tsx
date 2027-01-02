"use client";
import {useState} from "react";
import {strengthView,type FxReview,type StrengthRow} from "@/lib/cot/fx-comparison";


function pct(n:number|null){
 return n==null?"—":<span className={n>=.05?"text-emerald-300":n<=-.05?"text-rose-300":"text-slate-300"}>{n>0?"+":""}{n.toFixed(2)}%</span>
}
export default function StrengthPanel({rows}:{rows:StrengthRow[]}){
 const [key,setKey]=useState<keyof FxReview>("week");
 const {fx,lines,first,matched,failed}=strengthView(rows,key);
 if(!fx.length)return null;
 return <section className="my-4 min-w-0 rounded-xl border border-white/10 bg-white/[.02] p-4 text-sm text-slate-100">
  <div className="flex flex-wrap items-center justify-between gap-3">
   <div><h2 className="font-semibold">Currency strength vs COT</h2>
   <p className="mt-1 text-xs text-slate-400">MT5 daily closes {matched&&" · "+first.from+" → "+first.to}</p></div>
   <div className="flex gap-1">{(["prior","week","month"] as const).map(k=><button type="button" key={k} aria-pressed={key===k} onClick={()=>setKey(k)}
     className={"rounded-lg px-3 py-2 text-xs "+(key===k?"bg-violet-500/25 text-violet-200":"bg-white/5 text-slate-300")}>
     {k==="prior"?"Prior report":k==="week"?"7 days":"28 days"}</button>)}</div>
  </div>
  {!matched?<p className="mt-4 text-amber-200">{failed?"Couldn’t load MT5 daily closes.": "The selected dates lack a complete set of 28 pairs."} <button type="button" className="underline" onClick={()=>window.location.reload()}>Retry</button></p>:
  <div className="mt-4 grid gap-2 lg:grid-cols-2">
   {lines.map(s=><div key={s.code} className="rounded-lg border border-white/10 bg-black/20 p-3">
    <div className="flex flex-wrap justify-between gap-2">
     <b>{s.code} <span className="text-slate-400">#{s.rank}/8</span></b>
     <span className="text-xs text-slate-300">{s.code==="USD"?"Inferred USD":s.flow==null?"No matched COT change":"Net Δ "+s.flow.toLocaleString("en-GB",{signDisplay:"exceptZero"})+" contracts"}</span>
    </div>
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs tabular-nums text-slate-400">
     <span>Basket {pct(s.basket)}</span>
     {s.code!=="USD"&&<><span>vs USD {pct(s.vsUsd)}</span><span>Crosses {pct(s.cross)}</span></>}
     <span>Beat {s.wins}/{s.code==="USD"?7:6}</span>
    </div>
    {s.code!=="USD"&&<p className="mt-2 text-xs text-violet-200">{[s.flow!=null?s.assessment:null,s.watch].filter(Boolean).join(" · ")}</p>}
   </div>)}
  </div>}
  <details className="mt-3 text-xs leading-5 text-slate-400"><summary className="cursor-pointer">How to read this</summary>
   Rank uses the average of seven signed pair moves. Crosses exclude USD. Beat counts positive moves.
   Alignment compares the change in net non-commercial contracts with the direction of each price measure. Moves below 0.05% in magnitude count as flat.
   All periods end on the position date. Missing COT dates are never substituted. Divergence alone cannot confirm short covering or liquidation.
  </details>
 </section>
}
