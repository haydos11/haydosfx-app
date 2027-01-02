import {readOfficial} from "@/lib/economy/official-read";
import {fetchFredSeries} from "@/lib/economy/fred";
import {compound, economies, metrics, type Dataset,type Values} from "@/lib/economy/compare";

export const dynamic="force-dynamic";
const policy:Record<string,string>={uk:"boe",ca:"boc",eu:"ecb-deposit",au:"rba",nz:"rbnz",jp:"boj",ch:"snb"};
export async function GET(){
 const end=new Date().toISOString().slice(0,10);
 const result:Dataset={};
 const sources=new Map<string,[string,string]>();
 for(const m of metrics){
   result[m.id]={};
   for(const {code} of economies){
     if(code==="us"&&!["cpi-yoy","core-cpi-yoy"].includes(m.id))continue;
     if(m.id==="core-cpi-yoy"&&code==="ca")continue;
     if(m.id==="retail-sales-mom"&&code==="ca")continue;
     if(m.id==="gdp-yoy"&&code==="ca")continue;
     if(m.id==="cpi-mom"&&code==="au")continue;
     const slug=m.id==="policy"?policy[code]+"-rate":
       code==="jp"&&m.id==="core-cpi-yoy"?"cpi-ex-food-energy-yoy":
       code==="jp"&&m.id==="cpi-mom"?"cpi-mom-nsa":m.id;
     sources.set(code+"-"+slug,[m.id,code]);
   }
 }
 const key=process.env.FRED_API_KEY;
 async function fred(id:string){
   if(!key)return [];
   return fetchFredSeries(id,"1989-01-01",end,key,{retries:0,timeoutMs:9000,revalidate:3600}).catch(()=>[]);
 }
 const [saved,cpi,core,gdp,jobs,rate,participation,industry]=await Promise.all([
   readOfficial([...sources.keys()],"1990-01-01",end).catch(()=>null),
   fred("CPIAUCNS"),fred("CPILFENS"),fred("GDPC1"),fred("UNRATE"),fred("DFEDTARU"),fred("CIVPART"),fred("INDPRO")
 ]);
 function add(metric:string,id:string,points:{date:string;value:number}[],lag=0){
   const history=new Map(points.map(p=>[p.date,p.value]));
   const values:Values={};
   for(const p of points){
     if(p.date<"1990-01-01")continue;
     const prior=new Date(p.date);
     prior.setUTCMonth(prior.getUTCMonth()-lag);
     const base=history.get(prior.toISOString().slice(0,10));
     if(lag&&!base)continue;
     const value=lag?(p.value/Number(base)-1)*100:p.value;
     if(Number.isFinite(value))values[p.date.slice(0,7)]=value;
   }
   if(Object.keys(values).length)result[metric].us={values,quarterly:id==="GDPC1",source:"FRED · "+id};
 }
 add("cpi-yoy","CPIAUCNS",cpi,12);
 add("cpi-mom","CPIAUCNS",cpi,1);
 add("core-cpi-yoy","CPILFENS",core,12);
 add("gdp-yoy","GDPC1",gdp,12);
 add("gdp-qoq","GDPC1",gdp,3);
 add("unemployment-rate","UNRATE",jobs);
 add("policy","DFEDTARU",rate);
 add("participation-rate","CIVPART",participation);
 add("industrial-production-mom","INDPRO",industry,1);
 for(const [id,[metric,code]] of sources){
   const row=saved?.get(id);
   if(!row?.points.length)continue;
   const quarterly=row.frequency==="quarterly";
   const def=metrics.find(m=>m.id===metric)!;
   if(!def.both&&Boolean(def.quarter)!==quarterly)continue;
   const values:Values={...result[metric][code]?.values};
   for(const p of row.points)if(Number.isFinite(p.value))values[p.date.slice(0,7)]=p.value;
   result[metric][code]={values,quarterly,source:code==="us"?"BLS · FRED history":row.provider};
 }
 for(const code of ["uk","ca"]){
   const line=result["gdp-qoq"][code];
   if(line)result["gdp-yoy"][code]={...line,source:line.source+" · compounded",values:compound(line.values)};
 }
 return Response.json({data:result,partial:!saved||[cpi,core,gdp,jobs,rate,participation,industry].some(x=>!x.length)},
  {headers:{"Cache-Control":"private, max-age=300"}});
}
