import {fetchFredSeries,type FredPoint} from "@/lib/economy/fred";
const codes=new Map(Object.entries({GBP:"GB",USD:"US",EUR:"DE",CAD:"CA",JPY:"JP",AUD:"AU",NZD:"NZ",CHF:"CH"}));
async function canada(){
 const id="BD.CDN.2YR.DQ.YLD";
 const r=await fetch("https://www.bankofcanada.ca/valet/observations/"+id+"/json?recent=45",{next:{revalidate:14400},signal:AbortSignal.timeout(9000)});
 if(!r.ok)throw Error();
 const data=await r.json() as {observations:Array<{d:string}&Record<string,{v:string}>>};
 return data.observations.flatMap(o=>o[id]?.v&&Number.isFinite(+o[id].v)?[{date:o.d,value:+o[id].v}]:[]);
}
function align(a:FredPoint[],b:FredPoint[]){
 const values=new Map(b.map(p=>[p.date,p.value]));
 return a.flatMap(({date,value})=>{
  const other=values.get(date);
  return other===undefined?[]:[{date,a:value,b:other,bp:Math.round((value-other)*100)}];
 }).sort((x,y)=>y.date.localeCompare(x.date));
}
export async function GET(req:Request){
 const q=new URL(req.url).searchParams;
 const a=codes.get(q.get("a")??""),b=codes.get(q.get("b")??"");
 const key=process.env.FRED_API_KEY;
 if(!key)return Response.json({error:"Unavailable"},{status:503});
 if(!a||!b||a===b)return Response.json({error:"Choose two different currencies"},{status:400});
 const end=new Date().toISOString().slice(0,10);
 const start=(Number(end.slice(0,4))-2)+end.slice(4);
 const fred=(id:string)=>fetchFredSeries(id,start,end,key,{timeoutMs:9500,retries:0,revalidate:14400}).catch(()=>[]);
 const ten=(code:string)=>fred("IRLTLT01"+code+"M156N");
 const [left,right,us,ca,ex,im]=await Promise.all([ten(a),ten(b),fred("DGS2"),canada().catch(()=>[]),fred("XTEXVA01CNM667S"),fred("XTIMVA01CNM667S")]);
 const trade=[ex,im].map(rows=>{
   const last=rows.at(-1);
   if(!last)return null;
   const base=rows.find(p=>p.date===(Number(last.date.slice(0,4))-1)+last.date.slice(4));
   return base?.value?{date:last.date,yoy:100*(last.value/base.value-1)}:null;
 });
 return Response.json({monthly:align(left,right).slice(0,13),daily:align(us,ca).slice(0,2),trade});
}
