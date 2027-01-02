import {claimantLevels} from "./uk/claims";
import {confidence,areas} from "./confidence";
import {additionalJobs} from "./external";
// Provider dates are observation periods. They are never calendar release timestamps.
type Point = { date: string; value: number; released?:string; nextRelease?:string };
type Frequency = "daily" | "monthly" | "quarterly";
type Output = {id:string; provider:string; frequency:Frequency; points:Point[]};
type Job = () => Promise<Output[]>;
const today=()=>new Date().toISOString().slice(0,10);
const month=(s:string)=>s.slice(0,7)+"-01";

async function request(url:string, body?:unknown){
  const response=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(14000),
    ...(body ? {method:"POST",body:JSON.stringify(body),headers:{"Content-Type":"application/json"}} : {})});
  if(!response.ok) throw new Error("Upstream "+response.status);
  return response;
}
function point(date:string,raw:unknown):Point[]{
  if((typeof raw!=="string"&&typeof raw!=="number")||String(raw).trim()===""||!Number.isFinite(Number(raw)))return [];
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<"2014-01-01"||date>today()||!Number.isFinite(Date.parse(date)))return [];
  return [{date,value:Number(raw)}];
}
export function change(points:Point[],lag:number,scale?:number){
  const index=new Map(points.map(p=>[p.date,p.value]));
  return points.flatMap(({date,value})=>{
    const prior=new Date(date);
    prior.setUTCMonth(prior.getUTCMonth()-lag);
    const base=index.get(prior.toISOString().slice(0,10));
    if(base==null||(!scale&&base===0))return [];
    return point(date,scale?Math.round((value-base)*scale):Number(((value/base-1)*100).toFixed(2)));
  });
}
function series(id:string,provider:string,points:Point[],frequency:Frequency="monthly"):Output{
  const unique=new Map<string,Point>();
  for(const p of points.sort((a,b)=>a.date.localeCompare(b.date))){
    unique.set(frequency==="daily"?month(p.date):p.date,p);
  }
  return {id,provider,points:[...unique.values()],frequency};
}
const onsPaths={
  jobs:"employmentandlabourmarket/peopleinwork/employmentandemployeetypes",
  qna:"economy/grossdomesticproductgdp",
  ppi:"economy/inflationandpriceindices",
  mm23:"economy/inflationandpriceindices",
  mgdp:"economy/grossdomesticproductgdp",
  lms:"employmentandlabourmarket/peoplenotinwork/unemployment",
  wages:"employmentandlabourmarket/peopleinwork/earningsandworkinghours",
  drsi:"businessindustryandtrade/retailindustry",
  mret:"economy/nationalaccounts/balanceofpayments"
};
function ons(dataset:keyof typeof onsPaths,code:string,slug:string,transform?:(p:Point[])=>Point[]):Job{
  return async()=>{
    const url="https://www.ons.gov.uk/"+onsPaths[dataset]+"/timeseries/"+code+"/"+(["wages","jobs"].includes(dataset)?"lms":dataset)+"/data";
    const data=await (await request(url)).json() as {description?:{releaseDate?:string;nextRelease?:string};quarters:{date:string;value:string}[];months:{date:string;value:string}[]};
    const points=(dataset==="qna"?data.quarters:data.months).flatMap(row=>{
      const [year,m]=row.date.split(" ");
      const n=dataset==="qna"?Number(m.slice(1))*3-2:"JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ").indexOf(m)+1;
      return n?point(year+"-"+String(n).padStart(2,"0")+"-01",row.value):[];
    });
    const output=series("uk-"+slug,"ONS · "+code.toUpperCase(),transform?transform(points):points,dataset==="qna"?"quarterly":"monthly");
    const last=output.points.at(-1);
    const release=data.description?.releaseDate?.slice(0,10);
    const next=Date.parse((data.description?.nextRelease??"")+" UTC");
    if(last&&release&&release>=last.date&&release<=today()){
      last.released=release;
      if(Number.isFinite(next))last.nextRelease=new Date(next).toISOString().slice(0,10);
    }
    return [output];
  };
}
function euro(slug:string,query:string,quarterly=false):Job{
  return async()=>{
    const url="https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/"+query+"&geo=EA21&sinceTimePeriod=2015";
    const data=await (await request(url)).json() as {size:number[];id:string[];dimension:{time:{category:{index:Record<string,number>}}};value:Record<string,number>};
    if(data.id.at(-1)!=="time"||data.size.slice(0,-1).some(n=>n!==1))throw new Error("Ambiguous Eurostat series");
    const points=Object.entries(data.dimension.time.category.index).flatMap(([key,i])=>{
      const date=quarterly?key.slice(0,4)+"-"+["01","04","07","10"][Number(key.slice(-1))-1]+"-01":month(key);
      return point(date,data.value[i]).map(p=>slug==="trade-balance"?{...p,value:Math.round(p.value*1e6)}:p);
    });
    return [series("eu-"+slug,"Eurostat · EA21",points,quarterly?"quarterly":"monthly")];
  };
}
function rate(slug:string,provider:string,url:string,ecb=false):Job{
  return async()=>{
    const rows=(await (await request(url)).text()).replaceAll('"','').trim().split(/\r?\n/);
    const header=rows.shift()!.split(",");
    const points=rows.flatMap(line=>{
      const cells=line.split(",");
      if(ecb)return point(cells[header.indexOf("TIME_PERIOD")],cells[header.indexOf("OBS_VALUE")]);
      const ms=Date.parse(cells[0]+" UTC");
      return Number.isFinite(ms)?point(new Date(ms).toISOString().slice(0,10),cells[1]):[];
    });
    return [series(slug,provider,points,"daily")];
  };
}
function ecb(slug:string,id:string){
  return rate("eu-ecb-"+slug,"ECB · "+id,"https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR."+id+".LEV?format=csvdata&startPeriod=2015-01-01",true);
}
type StatRow={object?:{vectorId:number;vectorDataPoint?:{refPer:string;value:number|null;releaseTime?:string}[]}};
const vectors:Record<number,[string,number?,number?][]> = {
  52300157:[["housing-starts"]],
  1446859483:[["retail-sales-mom",1]],
  87008984:[["trade-balance"]],
  41690973:[["cpi-yoy",12],["cpi-mom",1]],
  65201210:[["gdp-mom",1],["gdp-yoy",12]],
  2062811:[["employment-change",1,1000]],
  2062812:[["full-time-employment-change",1,1000]],
  2062813:[["part-time-employment-change",1,1000]],
  2062815:[["unemployment-rate"]],
  2062816:[["participation-rate"]],
  62305752:[["gdp-qoq",3]]
};
async function statcan(){
  const url="https://www150.statcan.gc.ca/t1/wds/rest/getDataFromVectorsAndLatestNPeriods";
  const rows=await (await request(url,Object.keys(vectors).map(id=>({vectorId:Number(id),latestN:160})))).json() as StatRow[];
  return rows.flatMap(row=>{
    const obj=row.object;
    if(!obj?.vectorDataPoint||!vectors[obj.vectorId])return [];
    const values=obj.vectorDataPoint.flatMap(p=>point(month(p.refPer),p.value));
    return vectors[obj.vectorId].map(([slug,lag,scale])=>{const out=series("ca-"+slug,"Statistics Canada · v"+obj.vectorId,
      lag?change(values,lag,scale):["trade-balance","housing-starts"].includes(slug)?values.map(p=>({...p,value:Math.round(p.value*(slug==="housing-starts"?1000:1e6))})):values,slug==="gdp-qoq"?"quarterly":"monthly");
      const last=out.points.at(-1);
      const stamp=obj.vectorDataPoint?.find(p=>month(p.refPer)===last?.date)?.releaseTime?.slice(0,10);
      if(last&&stamp&&stamp>=last.date&&stamp<=today())last.released=stamp;
      return out;
    });
  });
}
function boc(code:string,slug:string,lag?:number):Job{
  return async()=>{
    const url="https://www.bankofcanada.ca/valet/observations/"+code+"/json?start_date=2014-01-01";
    const {observations}=await (await request(url)).json() as {observations:Array<{d:string}&Record<string,{v:string}>>};
    const daily=code==="V39079";
    const values=observations.flatMap(row=>point(daily?row.d:month(row.d),row[code]?.v));
    return [series("ca-"+slug,"Bank of Canada · "+code,lag?change(values,lag):values,daily?"daily":"monthly")];
  };
}
const jobs:Record<string,Job[]>={
  ...additionalJobs(change,series),
  uk:[
    async()=>{
      const {points,released}=await claimantLevels();
      const output=series("uk-claimant-count-change","ONS · CLA01 (SA)",change(points,1,1000));
      const last=output.points.at(-1);
      if(!last||last.date<"2026-11-01")throw Error("Incomplete CLA01 release");
      if(released&&released>=last.date&&released<=today())last.released=released;
      return [output];
    },
    ons("mm23","d7nn","services-cpi-yoy"),ons("wages","kac3","total-pay-yoy"),
    ons("jobs","mgrz","employment-change",p=>change(p,3,1000)),
    ons("qna","ihyq","gdp-qoq"),
    ons("ppi","ghip","ppi-input-yoy",p=>change(p,12)),
    ons("ppi","gb7s","ppi-output-yoy",p=>change(p,12)),
    ons("mm23","d7g7","cpi-yoy"),ons("mm23","dko8","core-cpi-yoy"),
    ons("mm23","d7oe","cpi-mom"),ons("mm23","dkc6","core-cpi-mom",p=>change(p,1)),
    ons("mm23","l55o","cpih-yoy"),
    ons("mgdp","ecyx","gdp-mom"),ons("lms","mgsx","unemployment-rate"),
    ons("wages","kai9","average-earnings-regular-yoy"),
    ons("drsi","j5ek","retail-sales-mom",p=>change(p,1)),
    ons("mret","ikbj","trade-balance",p=>p.map(r=>({...r,value:r.value*1e6}))),
    rate("uk-boe-rate","Bank of England · IUDBEDR","https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/2015&Dateto=now&SeriesCodes=IUDBEDR&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N")
  ],
  eu:[
    euro("industry-confidence","ei_bsin_m_r2?indic=BS-ICI&unit=BAL&s_adj=SA"),
    euro("services-confidence","ei_bsse_m_r2?indic=BS-SCI&unit=BAL&s_adj=SA"),
    euro("ppi-mom","sts_inppd_m?indic_bt=PRC_PRR_DOM&unit=PCH_PRE&nace_r2=B-D&s_adj=NSA"),
    euro("ppi-yoy","sts_inppd_m?indic_bt=PRC_PRR_DOM&unit=PCH_SM&nace_r2=B-D&s_adj=NSA"),
    euro("trade-balance","ei_etea_m?stk_flow=BAL_RT&unit=MIO-EUR-SA&partner=EXT_EA21&indic=ET-T"),
    euro("cpi-yoy","prc_hicp_minr?coicop18=TOTAL&unit=RCH_A"),
    euro("core-cpi-yoy","prc_hicp_minr?coicop18=TOT_X_NRG_FOOD&unit=RCH_A"),
    euro("cpi-mom","prc_hicp_minr?coicop18=TOTAL&unit=RCH_M"),
    euro("core-cpi-mom","prc_hicp_minr?coicop18=TOT_X_NRG_FOOD&unit=RCH_M"),
    euro("gdp-yoy","namq_10_gdp?na_item=B1GQ&s_adj=SCA&unit=CLV_PCH_SM",true),
    euro("retail-sales-yoy","sts_trtu_m?indic_bt=VOL_SLS&unit=PCH_SM&nace_r2=G47&s_adj=CA"),
    ecb("marginal-lending-rate","MLFR"),
    euro("gdp-qoq","namq_10_gdp?na_item=B1GQ&s_adj=SCA&unit=CLV_PCH_PRE",true),
    euro("unemployment-rate","une_rt_m?sex=T&unit=PC_ACT&age=TOTAL&s_adj=SA"),
    euro("industrial-production-mom","sts_inpr_m?indic_bt=PRD&unit=PCH_PRE&nace_r2=B-D&s_adj=SCA"),
    euro("retail-sales-mom","sts_trtu_m?indic_bt=VOL_SLS&unit=PCH_PRE&nace_r2=G47&s_adj=SCA"),
    ecb("rate","MRR_FR"),ecb("deposit-rate","DFR")
  ],
  ca:[statcan,boc("V39079","boc-rate"),boc("V41693242","core-cpi-yoy",12),boc("CPI_TRIM","trimmed-cpi-yoy"),boc("CPI_MEDIAN","median-cpi-yoy"),boc("V41693242","core-cpi-mom",1)]
};
export async function collect(country:string){
  const results:Output[]=[];
  const errors:string[]=[];
  const warnings:string[]=[];
  const work=jobs[country].slice();
  if(areas[country])work.push(()=>confidence(country));
  const queue=[...work.entries()];
  async function worker(){
    while(queue.length){
      const item=queue.shift();
      if(!item)return;
      try{
        const data=await item[1]();
        for(const series of data){
          if(series.points.length<(series.id.startsWith("jp-")&&series.id.includes("cpi")?10:series.id.startsWith("au-monthly-")?1:12))errors.push(series.id+" incomplete");
          else results.push(series);
        }
       }catch(e){
        if(country==="au"&&item[0]<2){
          warnings.push(item[0]===0?"ABS trimmed mean unavailable":"ABS spending unavailable");
          continue;
        }
        errors.push(country+"-"+item[0]+" "+(e instanceof Error?e.message.slice(0,75):"failed"));}
    }
  }
  await Promise.all([worker(),worker(),worker()]);
  return {results,errors,warnings};
}
