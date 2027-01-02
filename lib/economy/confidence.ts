// OECD Composite Leading Indicators, monthly harmonised amplitude-adjusted indices.
export const areas:Record<string,string>={uk:"GBR",ca:"CAN",au:"AUS",jp:"JPN",nz:"NZL",ch:"CHE"};
export async function confidence(country:string){
  const area=areas[country];
  if(!area)throw Error("Unknown survey area");
  const url="https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI,/"+area+".M.BCICP+CCICP.IX._Z.AA.IX._Z.H?startPeriod=2015-01";
  const r=await fetch(url,{signal:AbortSignal.timeout(22000),cache:"no-store"});
  if(!r.ok)throw Error("OECD HTTP "+r.status);
  const xml=await r.text();
  const measures=["BCICP","CCICP"];
  const data=measures.map(()=>new Map<string,number>());
  for(const part of xml.matchAll(/<generic:Series>([\s\S]*?)<\/generic:Series>/g)){
    const key=part[1].split("</generic:SeriesKey>")[0];
    if(!key.includes('id="REF_AREA" value="'+area+'"'))continue;
    const index=measures.findIndex(m=>key.includes('id="MEASURE" value="'+m+'"'));
    if(index<0)continue;
    for(const obs of part[1].matchAll(/<generic:Obs>([\s\S]*?)<\/generic:Obs>/g)){
      const period=/id="TIME_PERIOD" value="(\d{4}-\d{2})"/.exec(obs[1])?.[1];
      const value=Number(/<generic:ObsValue value="([^"]+)"/.exec(obs[1])?.[1]);
      if(period&&period<=new Date().toISOString().slice(0,7)&&value>0&&Number.isFinite(value))data[index].set(period+"-01",value);
    }
  }
  return data.map((rows,i)=>({
    id:country+(i===0?"-oecd-business":"-oecd-consumer"),
    provider:"OECD · "+measures[i]+" · long-run average 100",
    frequency:"monthly" as const,
    points:[...rows].sort(([a],[b])=>a.localeCompare(b)).map(([date,value])=>({date,value}))
  }));
}
