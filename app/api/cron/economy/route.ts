import {supabaseAdmin} from "@/lib/db/supabase-admin";
import {collect} from "@/lib/economy/official";

export const runtime="nodejs";
export const maxDuration=90;

export async function POST(req:Request){
  const secret=process.env.CRON_SECRET;
  if(!secret||req.headers.get("authorization")!=="Bearer "+secret)
    return Response.json({error:"Unauthorized"},{status:401});
  const country=new URL(req.url).searchParams.get("country")??"";
  if(!["uk","eu","ca","au","nz","jp","ch"].includes(country))return Response.json({error:"Unknown country"},{status:400});
  const {results,errors}=await collect(country);
  const table="economy_official_series";
  const prior=await supabaseAdmin.from(table).select("id,latest_date,points").like("id",country+"-%");
  if(prior.error)return Response.json({error:"Storage unavailable"},{status:503});
  const writes=[];
  for(const s of results){
    const last=s.points.at(-1)!;
    const previous=prior.data.find(p=>p.id===s.id);
    if(previous && (last.date<previous.latest_date || s.points.length<previous.points.length*.95)){
      errors.push(s.id+" truncated or older");
      continue;
    }
    const merged=new Map<string, {date:string;value:number}>();
    for(const p of [...(previous?.points??[]),...s.points])
      merged.set(s.frequency==="daily"?p.date.slice(0,7):p.date,p);
    writes.push({...s,points:[...merged.values()].sort((a,b)=>a.date.localeCompare(b.date)),latest_date:last.date,refreshed_at:new Date().toISOString()});
  }
  if(writes.length){
    const saved=await supabaseAdmin.from(table).upsert(writes,{onConflict:"id"});
    if(saved.error)return Response.json({error:"Storage write failed"},{status:503});
  }
  const expected:Record<string,number>={uk:8,eu:9,ca:17,au:13,nz:9,jp:10,ch:9};
  const ok=writes.length===expected[country]&&!errors.length;
  return Response.json({ok,country,updated:writes.length,errors},{status:ok?200:503});
}
