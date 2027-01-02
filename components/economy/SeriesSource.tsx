import {describe} from "@/lib/economy/releases";

export function SeriesSource({series:s}:{series:Parameters<typeof describe>[0]}){
  const info=describe(s);
  if(!info)return null;
  const late=s.refreshedAt&&Date.now()-Date.parse(s.refreshedAt)>86400000;
  return <div className="space-y-1 px-2 pb-3 text-xs leading-5 text-slate-400">
    <div className="flex flex-wrap gap-x-2 font-medium">
      <span className="text-slate-100">{info.title}</span>
      {info.detail&&<span className="text-violet-300">{info.detail}</span>}
    </div>
    {info.next&&<div>{info.next}</div>}
    {s.id.startsWith("eu-")&&s.id.includes("cpi")&&s.latestDate==="2026-11-01"&&Date.now()<Date.parse("2027-01-07")&&<div>Flash estimate due 6 Jan 2027</div>}
    <div>{s.provider??"Calendar"}{s.refreshedAt&&" · checked "+s.refreshedAt.slice(0,10)}</div>
    {info.warning&&<div className="text-amber-300">{info.warning}</div>}
    {late&&<div className="text-amber-300">Refresh overdue</div>}
  </div>;
}
