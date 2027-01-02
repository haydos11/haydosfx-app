import {csvLine} from "./bis";
type Point={date:string;value:number;released?:string;nextRelease?:string};
async function read(url:string,japan=false){
  const r=await fetch(url,{signal:AbortSignal.timeout(12000),cache:"no-store"});
  if(!r.ok)throw Error("Publisher HTTP "+r.status);
  return new TextDecoder(japan?"shift_jis":"utf-8").decode(await r.arrayBuffer());
}
const pad=(s:string)=>s.padStart(2,"0");
export async function japanPrices(tokyo:boolean){
  const area=tokyo?"t":"z";
  const root="https://www.stat.go.jp/data/cpi/";
  const [csv,html]=await Promise.all([
    read(root+"2025/csv/"+area+"mi2025aa.csv",true),
    read(root+"sokuhou/tsuki/index-"+area+".html",true).catch(()=>"")
  ]);
  const rows=csv.trim().split(/\r?\n/).map(csvLine);
  const codes=rows.find(r=>r.includes("0001")&&r.includes("0161"));
  if(!codes)throw Error("Japan CPI series codes changed");
  const stamp=html.replace(/<[^>]*>/g,"").replace(/\s/g,"").normalize("NFKC")
    .match(/(20\d\d)年.{0,10}?(\d{1,2})月分.{0,18}?(20\d\d)年(\d{1,2})月(\d{1,2})日公表/);
  return (code:string)=>{
    const i=codes.indexOf(code);
    const points:Point[]=[];
    for(const row of rows){
      if(!/^20\d{4}$/.test(row[0])||!(Number(row[i])>0))continue;
      const date=row[0].slice(0,4)+"-"+row[0].slice(4)+"-01";
      if(date>new Date().toISOString().slice(0,10))continue;
      const p:Point={date,value:Number(row[i])};
      if(stamp&&date===stamp[1]+"-"+pad(stamp[2])+"-01")
        p.released=stamp[3]+"-"+pad(stamp[4])+"-"+pad(stamp[5]);
      points.push(p);
    }
    return points;
  };
}
export async function japanLabour(){
  const html=await read("https://www.stat.go.jp/data/roudou/sokuhou/tsuki/",true);
  const s=html.replace(/<[^>]*>/g,"").replace(/\s/g,"").normalize("NFKC");
  const date=s.match(/(20\d\d)年.{0,9}?(\d{1,2})月分/);
  const release=s.match(/(20\d\d)年(\d{1,2})月(\d{1,2})日公表/);
  const rate=s.match(/完全失業率\(季節調整値\)は([\d.]+)%/);
  if(!date||!rate||!release||!(Number(rate[1])>0&&Number(rate[1])<30))throw Error("Japan labour release");
  return {date:date[1]+"-"+pad(date[2])+"-01",value:Number(rate[1]),released:release[1]+"-"+pad(release[2])+"-"+pad(release[3])};
}
export async function absLatest(spending:boolean){
  const slug=spending?"finance/monthly-household-spending-indicator":"price-indexes-and-inflation/consumer-price-index-australia";
  const html=await read("https://www.abs.gov.au/statistics/economy/"+slug+"/latest-release");
  const s=html.replace(/<[^>]*>|&nbsp;|&#160;/g," ").replace(/\s+/g," ");
  const period=s.match(/Reference period\s*([A-Za-z]+) (20\d\d)/i);
  const released=s.match(/Released\s*(\d{1,2})\/(\d{1,2})\/(20\d\d)/i);
  const rate=spending?s.match(/(rose|fell) ([\d.]+)% month-on-month on a current price, seasonally adjusted basis/i):
    s.match(/Trimmed mean (?:annual )?inflation (was) (-?[\d.]+)(?:%| per cent)/i);
  if(!period||!released||!rate)throw Error("ABS bulletin format");
  const date=new Date(period[1]+" 1, "+period[2]+" UTC").toISOString().slice(0,10);
  const value=Number(rate[2])*(rate[1].toLowerCase()==="fell"?-1:1);
  const stamp=released[3]+"-"+pad(released[2])+"-"+pad(released[1]);
  if(!(Math.abs(value)<40)||stamp<date||stamp>new Date().toISOString().slice(0,10))throw Error("Unexpected ABS result");
  return {date,value,released:stamp};
}
