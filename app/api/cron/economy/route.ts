import {parseBls,cpiKeys,seriesId} from "@/lib/economy/us-cpi";
import {supabaseAdmin} from "@/lib/db/supabase-admin";
import {collect} from "@/lib/economy/official";

export const runtime="nodejs";
export const maxDuration=90;

export async function POST(req:Request){
  const secret=process.env.CRON_SECRET;
  if(!secret||req.headers.get("authorization")!=="Bearer "+secret)
    return Response.json({error:"Unauthorized"},{status:401});
  const country=new URL(req.url).searchParams.get("country")??"";
  if(country==="us"){
    const xml=await req.text();
    if(xml.length>500000||!xml.includes("<id>bls.gov:feed:cpi</id>"))return Response.json({ok:false},{status:400});
    const now=new Date().toISOString();
    const reports=parseBls(xml,now.slice(0,10));
    const latest=reports[0];
    if(!latest||latest.period<"2026-11"||latest.values.cpi_mom==null||latest.values.core_cpi_mom==null)
      return Response.json({ok:false,error:"Check BLS release format"},{status:422});
    const prior=await supabaseAdmin.from("economy_official_series").select("id,points,latest_date").in("id",cpiKeys.map(seriesId));
    if(prior.error)return Response.json({ok:false},{status:503});
    const rows=cpiKeys.flatMap(key=>{
      const id=seriesId(key);
      const old=prior.data.find(p=>p.id===id);
      const points=new Map<string,{date:string;released:string;value:number}>();
      for(const p of old?.points??[])points.set(p.date,p);
      for(const report of reports){
        const date=report.period+"-01";
        if(Number.isFinite(report.values[key])&&(points.get(date)?.released??"")<=report.released)
          points.set(date,{date,released:report.released,value:report.values[key]});
      }
      const sorted=[...points.values()].sort((a,b)=>a.date.localeCompare(b.date));
      const last=sorted.at(-1);
      if(!last||last.released===old?.points?.at(-1)?.released&&last.value===old?.points?.at(-1)?.value)return [];
      return [{id,frequency:"monthly",provider:"BLS",latest_date:last.date,points:sorted,refreshed_at:now}];
    });
    if(rows.length){
      const saved=await supabaseAdmin.from("economy_official_series").upsert(rows,{onConflict:"id"});
      if(saved.error)return Response.json({ok:false},{status:503});
    }
    return Response.json({ok:true,country,updated:rows.length,released:latest.released});
  }
  if(!["uk","eu","ca","au","nz","jp","ch"].includes(country))return Response.json({error:"Unknown country"},{status:400});
  const {results,errors,warnings}=await collect(country);
  const table="economy_official_series";
  const prior=await supabaseAdmin.from(table).select("id,latest_date,points").like("id",country+"-%");
  if(prior.error)return Response.json({error:"Storage unavailable"},{status:503});
  const writes=[];
  for(const s of results){
    const last=s.points.at(-1)!;
    if(country==="ca"&&s.id.includes("cpi")&&!last.released){
      const headline=results.find(item=>item.id==="ca-cpi-yoy")?.points.at(-1);
      if(headline?.date===last.date&&headline.released)last.released=headline.released;
    }
    const previous=prior.data.find(p=>p.id===s.id);
    if(previous && (last.date<previous.latest_date || (!s.id.startsWith("au-monthly-")&&s.points.length<previous.points.length*.95))){
      errors.push(s.id+" truncated or older");
      continue;
    }
    const merged=new Map<string, {date:string;value:number}>();
    for(const p of [...(previous?.points??[]),...s.points]){
      const key=s.frequency==="daily"?p.date.slice(0,7):p.date;
      const existing=merged.get(key);
      const seen=previous&&p.date===last.date&&last.date>previous.latest_date;
      merged.set(key,{...(existing?.date===p.date?existing:{}),...p,...(seen?{firstSeen:new Date().toISOString().slice(0,10)}:{})});
    }
    writes.push({...s,points:[...merged.values()].sort((a,b)=>a.date.localeCompare(b.date)),latest_date:last.date,refreshed_at:new Date().toISOString()});
  }
  if(writes.length){
    const saved=await supabaseAdmin.from(table).upsert(writes,{onConflict:"id"});
    if(saved.error)return Response.json({error:"Storage write failed"},{status:503});
  }
  const expected:Record<string,number>={uk:20,eu:18,ca:20,au:20,nz:12,jp:18,ch:12};
  const ok=writes.length+warnings.length===expected[country]&&!errors.length;
  return Response.json({ok,country,updated:writes.length,errors,warnings},{status:ok?200:503});
}
