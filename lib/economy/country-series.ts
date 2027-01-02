import {getSupabaseAdmin} from "@/lib/supabase/admin";
import {officialCard,readOfficial} from "./official-read";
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
  const list=sets[setName];
  if(!Array.isArray(list))throw new Error("Unknown indicator set");
  const prefix=code==="GB"?"uk":code.toLowerCase();
  const surveys=code==="EU"?
    [["industry-confidence","Industrial confidence (balance, SA)"],["services-confidence","Services confidence (balance, SA)"]]:
    [["oecd-business","Business confidence index"],["oecd-consumer","Consumer confidence index"]];
  const defs=list.filter(d=>!d.slug.endsWith("-pmi")).map(d=>({...d}));
  const extra:Record<string,[string,string,boolean?][]>={
    uk:[["claimant-count-change","Claimant count change (MoM)",true],["services-cpi-yoy","Services CPI (YoY)"],["total-pay-yoy","Total pay incl. bonuses, excl. arrears (3m YoY)"],["employment-change","Employment change (3m vs prior 3m)",true],["gdp-qoq","Real GDP (QoQ)"]],
    eu:[["gdp-yoy","Real GDP (YoY)"]],
    ca:[["full-time-employment-change","Full-time employment change",true],["part-time-employment-change","Part-time employment change",true],["gdp-qoq","Real GDP (QoQ)"],["participation-rate","Participation rate"]],
    au:[["full-time-employment-change","Full-time employment change",true],["participation-rate","Participation rate"],["cpi-mom","CPI (MoM)"],["dwelling-approvals-mom","Dwelling approvals (MoM)"],["commodity-prices","RBA commodity price index (SDR)",true]],
    jp:[["tokyo-cpi-yoy","Tokyo CPI (YoY)"],["gdp-yoy","Real GDP (YoY)"]],
    ch:[["industrial-production-yoy","Industrial production (YoY)"],["gdp-yoy","Real GDP (YoY)"]],
    nz:[["participation-rate","Participation rate"]]
  };
  for(const [key,label,level] of extra[prefix]??[]){
    const slug=prefix+"-"+key;
    if((setName==="core"||(setName==="prices"&&key.includes("cpi")))&&!defs.some(d=>d.slug===slug))
      defs.push({slug,label,units:level?"level":"pct",decimals:level&&key!=="commodity-prices"?0:2});
  }
  if(setName==="labour"&&prefix==="uk")for(const d of defs){
    if(d.slug==="uk-employment-change-3m")d.slug="uk-employment-change";
    if(d.slug==="uk-average-earnings-total-yoy")d.slug="uk-total-pay-yoy";
  }
  if(setName==="core"||setName==="sentiment"){
    for(const [name,label] of surveys)defs.push({slug:prefix+"-"+name,label,units:"level",decimals:2});
  }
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
      }
    }catch{errors.push({id:def.slug,error:"Unable to build series"});}
  }
  return {series,errors};
}
