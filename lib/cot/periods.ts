// Dates here are CFTC position dates, independent of publication or ingestion time.
const DAY = 86400000;
export function shift(date: string, days: number) {
  return new Date(Date.parse(date+"T00:00:00Z")+days*DAY).toISOString().slice(0,10);
}
// CFTC release schedule. Keep exceptions separate from the position comparison clock.
const delays: Record<string,string> = {
  "2026-12-30":"2027-01-04", "2027-06-16":"2027-06-21",
  "2027-11-10":"2027-11-15", "2027-11-24":"2027-11-29", "2027-12-22":"2027-12-27"
};
export function publication(date:string) {
  return delays[date] ?? shift(date,date<"2026-12-14"?3:2);
}
export type Point = {
  date:string; net:number|null; usd?:number|null; long?:number|null; short?:number|null;
  oi?:number|null; smallUsd?:number|null; commUsd?:number|null;
};
function diff(a?:number|null,b?:number|null) {
  return a!=null && b!=null && Number.isFinite(a) && Number.isFinite(b) ? a-b : null;
}
function delta(a:Point,b:Point|undefined) {
  if(!b) return null;
  const days=(Date.parse(a.date)-Date.parse(b.date))/DAY;
  let weekdays=0;
  for(let i=1;i<=days;i++){
    const d=new Date(Date.parse(b.date)+i*DAY).getUTCDay();
    if(d!==0 && d!==6) weekdays++;
  }
  const net=diff(a.net,b.net);
  return {from:b.date,days,weekdays,net,usd:diff(a.usd,b.usd),long:diff(a.long,b.long),
    short:diff(a.short,b.short),oi:diff(a.oi,b.oi),smallUsd:diff(a.smallUsd,b.smallUsd),
    commUsd:diff(a.commUsd,b.commUsd),netPct:net!=null && b.net ? 100*net/Math.abs(b.net):null};
}
export function comparisons(points:Point[]) {
  const byDate=new Map(points.filter(p=>/^\d{4}-\d{2}-\d{2}$/.test(p.date)).map(p=>[p.date,p]));
  const sorted=[...byDate.keys()].sort();
  return new Map(sorted.map((date,i)=>{
    const current=byDate.get(date)!;
    const target=shift(date,-7);
    const report=delta(current,byDate.get(sorted[i-1]));
    const week=delta(current,byDate.get(target));
    return [date,{date,currentOi:current.oi,report,target,week}] as const;
  }));
}
export type Periods = {date:string;currentOi?:number|null;target:string;report:ReturnType<typeof delta>;week:ReturnType<typeof delta>};
type HistoryPoint = {
  report_date:string; net_noncommercial:number|null; usd_signed_exposure:number|null;
  long_noncommercial:number|null;short_noncommercial:number|null;oi_total:number|null;
  net_nonreportable?:number|null;net_commercial?:number|null;
};
export function historyPoint(r:HistoryPoint):Point {
  const factor=r.net_noncommercial && r.usd_signed_exposure!=null ? r.usd_signed_exposure/r.net_noncommercial:null;
  return {date:r.report_date.slice(0,10),net:r.net_noncommercial,usd:r.usd_signed_exposure,
    long:r.long_noncommercial,short:r.short_noncommercial,oi:r.oi_total,
    smallUsd:factor!=null && r.net_nonreportable!=null ? factor*r.net_nonreportable:null,
    commUsd:factor!=null && r.net_commercial!=null ? factor*r.net_commercial:null};
}
export function trailing52(points:Point[]) {
  const end=points.at(-1)?.date;
  if(!end) return {net:[],usd:[],oi:[]};
  const cutoff=shift(end,-364);
  const rows=points.filter(p=>p.date>cutoff && p.date<=end);
  const values=(key:"net"|"usd"|"oi")=>rows.map(r=>r[key]).filter((v):v is number=>v!=null && Number.isFinite(v));
  return {net:values("net"),usd:values("usd"),oi:values("oi")};
}
