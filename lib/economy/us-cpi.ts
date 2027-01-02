import {readOfficial} from "./official-read";
type Print={period:string;released:string;values:Record<string,number>;saved?:boolean};
const months="january february march april may june july august september october november december".split(" ");

// Confirmed from Table A, https://www.bls.gov/news.release/archives/cpi_12102026.htm
const archived:Print={period:"2026-11",released:"2026-12-10",saved:true,
  values:{cpi_mom:-0.1,cpi_yoy:3.7,core_cpi_mom:0.2,core_cpi_yoy:2.9}};

function change(phrase:string){
  const m=phrase.trim().match(/^(?:was |were |remained )?(unchanged|flat|rose|increased|advanced|climbed|up|fell|decreased|declined|dropped|down)\b(?: by)?(?: (\d+(?:\.\d+)?) percent)?/i);
  if(!m)return;
  if(/^(unchanged|flat)$/i.test(m[1]))return 0;
  if(!m[2]||Number(m[2])>50)return;
  return (/^(fell|decreased|declined|dropped|down)$/i.test(m[1])?-1:1)*Number(m[2]);
}

export function parseBls(xml:string,today:string){
  const prints:Print[]=[];
  for(const entry of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)){
    const released=entry[1].match(/<published>(\d{4}-\d\d-\d\d)T/)?.[1];
    const content=entry[1].match(/<content>([\s\S]*?)<\/content>/)?.[1].replace(/\s+/g," ").trim();
    if(!released||released>today||!content)continue;
    const match=content.match(/^In ([A-Za-z]+), the Consumer Price Index for All Urban Consumers (.+?)\. The index for all items less food and energy (.+)$/i);
    if(!match)continue;
    const month=months.indexOf(match[1].toLowerCase())+1;
    if(!month)continue;
    const year=Number(released.slice(0,4))-(month>Number(released.slice(5,7))?1:0);
    const period=year+"-"+String(month).padStart(2,"0");
    if(Date.parse(released)-Date.parse(period+"-01")>125*86400000)continue;
    const values:Record<string,number>={};
    for(const [key,text] of [["cpi",match[2]],["core_cpi",match[3]]]){
      const parts=text.split(/\(SA\)/i);
      if(parts.length!==2)continue;
      const monthly=change(parts[0]);
      if(monthly!==undefined)values[key+"_mom"]=monthly;
      if(/(?:12 months|over the year).*\(NSA\)/i.test(parts[1])){
        const annual=change(parts[1].replace(/^[,; ]*(?:and )?/i,""));
        if(annual!==undefined)values[key+"_yoy"]=annual;
      }
    }
    if(Object.keys(values).length)prints.push({period,released,values});
  }
  return prints.sort((a,b)=>b.released.localeCompare(a.released));
}
async function liveCpi(){
  try{
    const res=await fetch("https://www.bls.gov/feed/cpi.rss",{next:{revalidate:900},signal:AbortSignal.timeout(4500)});
    if(res.ok)return [...parseBls(await res.text(),new Date().toISOString().slice(0,10)),archived];
  }catch{/* Archived releases are only eligible for their own month. */}
  return [archived];
}

export const cpiKeys=["cpi_mom","cpi_yoy","core_cpi_mom","core_cpi_yoy"];
export const seriesId=(key:string)=>"us-"+key.replaceAll("_","-");
async function storedCpi(){
  const today=new Date().toISOString().slice(0,10);
  const series=await readOfficial(cpiKeys.map(seriesId),"2020-01-01",today);
  const reports:Print[]=[];
  for(const key of cpiKeys){
    for(const p of series.get(seriesId(key))?.points??[]){
      const released=(p as {released?:string}).released;
      if(released&&released<=today&&Number.isFinite(p.value))
        reports.push({period:p.date.slice(0,7),released,values:{[key]:p.value}});
    }
  }
  return reports;
}
export async function blsCpi(){
  const [stored,live]=await Promise.all([storedCpi().catch(()=>[]),liveCpi()]);
  return [...stored,...live].sort((a,b)=>b.released.localeCompare(a.released));
}
