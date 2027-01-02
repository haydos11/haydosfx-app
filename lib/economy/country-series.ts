import {getSupabaseAdmin} from "@/lib/supabase/admin";
import {calendarCard,officialCard,readOfficial} from "./official-read";
import {buildSeriesFromMatchedRows,fetchCalendarRowsForCountry,loadMultiplierMap} from "./calendar/shared";
import {matchRowsToIndicator} from "./uk/mapper";
import type {CalendarIndicatorSet,EconomySeriesOut,EconomyError,Point} from "./types";

const contracts:Record<string,string>={GB:"6B",EU:"6E",CA:"6C",AU:"6A",NZ:"6N",CH:"6S",JP:"6J"};

async function readCot(code:string,start:string,end:string){
  const db=getSupabaseAdmin();
  const points:Point[]=[];
  for(let offset=0;;offset+=800){
    const {data,error}=await db.from("cot_reports").select("report_date,net_noncommercial")
      .eq("market_code",contracts[code]).gte("report_date",start).lte("report_date",end)
      .order("report_date").range(offset,offset+799);
    if(error)throw error;
    for(const r of data){
      if(r.net_noncommercial!=null&&Number.isFinite(Number(r.net_noncommercial)))
        points.push({date:r.report_date,value:Number(r.net_noncommercial)});
    }
    if(data.length<800)break;
  }
  return points;
}

export async function countrySeries(code:string,sets:CalendarIndicatorSet,
  {start,end=new Date().toISOString().slice(0,10),setName="core"}:{start:string;end?:string;setName?:string}){
  const defs=sets[setName];
  if(!Array.isArray(defs))throw new Error("Unknown indicator set");
  const series:EconomySeriesOut[]=[];
  const errors:EconomyError[]=[];
  const isCot=(id:string)=>id.includes("-cftc-");
  const [saved,cot]=await Promise.all([
    readOfficial(defs.map(d=>d.slug),start,end).catch(()=>{
      errors.push({id:"official",error:"Official data unavailable"});
      return null;
    }),
    defs.some(d=>isCot(d.slug))?readCot(code,start,end).catch(()=>{
      errors.push({id:"cot",error:"COT history unavailable"});
      return [];
    }):Promise.resolve([] as Point[])
  ]);
  // Verified ABS bulletins retained when automated access is unavailable.
  // Do not mix quarterly inflation or the retired retail series into these charts.
  const snapshots:Record<string,Point[]>={
    "au-monthly-trimmed-mean-cpi-yoy":[{date:"2026-08-01",value:3.5},{date:"2026-09-01",value:3.6},{date:"2026-10-01",value:3.8}],
    "au-monthly-household-spending-mom":[{date:"2026-10-01",value:0.1}]
  };
  const fallback=defs.some(d=>!isCot(d.slug)&&!saved?.has(d.slug))
    ? await Promise.all([loadMultiplierMap(),fetchCalendarRowsForCountry(start,code)]).catch(()=>{
        errors.push({id:"calendar",error:"Calendar unavailable"});
        return null;
      }):null;
  for(const def of defs){
    try{
      if(isCot(def.slug)){
        const last=cot.at(-1);
        if(last){
          const card={id:def.slug,label:def.label,units:def.units,decimals:0,points:cot,
            latest:last.value,latestDate:last.date,provider:"CFTC · "+contracts[code]+" · contracts",frequency:"report"};
          series.push(card);
        }
        continue;
      }
      const row=saved?.get(def.slug);
      if(row){
        const card=officialCard(row,def);
        if(card)series.push(card);
      }else if(snapshots[def.slug]){
        const points=snapshots[def.slug].filter(p=>p.date>=start&&p.date<=end);
        const last=points.at(-1);
        if(last){
          const card={...def,id:def.slug,latest:last.value,latestDate:last.date,points,frequency:"monthly",provider:"ABS · saved bulletin · live feed unavailable"};
          series.push(card);
        }
      }else if(fallback&&!def.slug.includes("cpi")){
        const matched=matchRowsToIndicator(fallback[1],def);
        const raw=buildSeriesFromMatchedRows(matched,def,fallback[0]);
        const card=raw&&calendarCard(raw,end);
        if(card)series.push(card);
      }
    }catch{errors.push({id:def.slug,error:"Unable to build series"});}
  }
  return {series,errors};
}
