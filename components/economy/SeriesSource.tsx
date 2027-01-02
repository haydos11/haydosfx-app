type Source={provider?:string;frequency?:string;latestDate:string|null;refreshedAt?:string};
export function SeriesSource({series:s}:{series:Source}){
  const d=s.latestDate;
  if(!d)return null;
  const period=s.frequency==="quarterly"?"Q"+Math.ceil(Number(d.slice(5,7))/3)+" "+d.slice(0,4)
    :s.frequency==="monthly"?d.slice(0,7):d;
  const age=(Date.now()-Date.parse(d))/86400000;
  const maxAge=s.frequency==="quarterly"?195:s.frequency==="monthly"?95:s.frequency==="daily"?10:s.frequency==="report"?12:45;
  const label=s.frequency==="report"?"as of":s.frequency==="release"?"released":s.frequency==="daily"?"observed":"period";
  return <div className="px-2 text-xs text-slate-400">
    {s.provider??"Calendar"} · {label} {period}
    {s.refreshedAt&&<span> · checked {s.refreshedAt.slice(0,10)}</span>}
    {age>maxAge&&<span className="ml-2 text-amber-300">Older reading</span>}
    {s.refreshedAt&&Date.now()-Date.parse(s.refreshedAt)>86400000&&<span className="ml-2 text-amber-300">Refresh overdue</span>}
  </div>;
}
