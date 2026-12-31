import type { Periods } from "@/lib/cot/periods";

function signed(n:number|null|undefined,usd:boolean) {
  if(n==null || !Number.isFinite(n)) return "—";
  return (n>0?"+":n<0?"−":"")+(usd?"$":"")+Math.abs(n).toLocaleString("en-GB",
    usd?{notation:"compact",maximumFractionDigits:2}:{maximumFractionDigits:0});
}
export default function PeriodChanges({periods:p,usd=false}:{periods?:Periods;usd?:boolean}) {
  const metric=usd?"usd":"net";
  return <div className="space-y-1 whitespace-nowrap text-xs tabular-nums">
    {(["report","week"] as const).map(k=>{
      const w=p?.[k], n=w?.[metric];
      const label=k==="week"?"7d":w?w.days+"d · "+w.weekdays+" weekdays":"Prior";
      const hint=w ? w.from+" → "+p?.date+" · "+w.days+" calendar days · "+w.weekdays+" weekdays (holidays included)"
        : k==="week" && p ? "No report for "+p.target : "No earlier report";
      return <div key={k} title={hint} className="flex items-baseline gap-2">
        <span className="text-slate-400">{k==="week"?"Week":"Prior"} {label==="Prior"?"":label}</span>
        <strong className={n==null || n===0?"text-slate-400":n>0?"text-emerald-300":"text-rose-300"}>{signed(n,usd)}</strong>
        <span className="text-slate-400">{w?.from ?? (k==="week" && p?"No "+p.target:"")}</span>
      </div>;
    })}
  </div>;
}