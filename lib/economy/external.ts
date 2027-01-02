import {nzRelease} from "./nz/latest";
import {bisValues,csvLine} from "./bis";
import {fetchFredSeries} from "./fred";

type Point={date:string;value:number};
type Frequency="monthly"|"quarterly"|"daily";
type Metric=[slug:string,lag?:number,scale?:number];

export function additionalJobs(change:(points:Point[],lag:number,scale?:number)=>Point[],
  series:(id:string,provider:string,points:Point[],frequency?:Frequency)=>{id:string;provider:string;points:Point[];frequency:Frequency}){
  function fred(country:string,id:string,freq:Frequency,...metrics:Metric[]){
    return async()=>{
      const apiKey=process.env.FRED_API_KEY;
      if(!apiKey)throw new Error("FRED key unavailable");
      const points=await fetchFredSeries(id,"2014-01-01",new Date().toISOString().slice(0,10),apiKey,{retries:0,timeoutMs:15000})
        .catch(()=>{throw new Error("FRED unavailable "+id)});
      return metrics.map(([slug,lag,scale])=>series(country+"-"+slug,"FRED · "+id,
        lag?change(points,lag,scale):points,freq));
    };
  }
  async function nzGrowth(){
    const [history,recent]=await Promise.all([
      Promise.all([fred("nz","NAEXKP01NZQ657S","quarterly",["gdp-qoq"])(),fred("nz","NZLGDPRQPSMEI","quarterly",["gdp-yoy"])()]).then(all=>all.flat()),
      nzRelease().catch(()=>[])
    ]);
    return history.map(prior=>{
      if(!recent.length||recent.at(-1)!.date<=(prior.points.at(-1)?.date??""))return prior;
      const values=new Map(prior.points.map(p=>[p.date,p]));
      for(const p of change(recent,prior.id.endsWith("-yoy")?12:3))values.set(p.date,p);
      return series(prior.id,"Stats NZ · Table 7 / FRED",[...values.values()],"quarterly");
    });
  }
  function policy(country:string,slug:string){
    return async()=>[series(country+"-"+slug,"BIS · policy rate",await bisValues("CBPOL",country),"daily")];
  }
  function inflation(country:string){
    return async()=>[series(country+"-cpi-yoy","BIS · CPI",await bisValues("LONG_CPI",country),country==="nz"?"quarterly":"monthly")];
  }
  function rba(table:string,freq:Frequency,metrics:Record<string,Metric[]>){
    return async()=>{
      const res=await fetch("https://www.rba.gov.au/statistics/tables/csv/"+table+"-data.csv",
        {signal:AbortSignal.timeout(14000),next:{revalidate:14400}});
      if(!res.ok)throw new Error("RBA unavailable "+table);
      const lines=(await res.text()).split(/\r?\n/).map(csvLine);
      const ids=lines.find(l=>/series id/i.test(l[0]));
      if(!ids)throw new Error("Missing RBA codes");
      return Object.entries(metrics).flatMap(([id,outputs])=>{
        const column=ids.indexOf(id);
        const points=lines.flatMap(line=>{
          const match=/^\d{2}\/(\d{2})\/(\d{4})$/.exec(line[0]);
          if(!match||!line[column]||!Number.isFinite(Number(line[column])))return [];
          const date=match[2]+"-"+match[1]+"-01";
          if(date<"2014-01-01"||date>new Date().toISOString().slice(0,10))return [];
          return [{date,value:Number(line[column])}];
        });
        return outputs.map(([slug,lag,scale])=>series("au-"+slug,"RBA · "+id,
          lag?change(points,lag,scale):points,freq));
      });
    };
  }
  return {
    au:[
      policy("au","rba-rate"),
      rba("h4","quarterly",{GWPIYP:[["wage-price-index-yoy"]]}),
      rba("g4","monthly",{GCPIAGYPM:[["cpi-yoy"]]}),
      rba("g1","quarterly",{GCPIAGQP:[["cpi-qoq"]],GCPIOCPMTMYP:[["trimmed-mean-cpi-yoy"]],GCPIOCPMTMQP:[["trimmed-mean-cpi-qoq"]]}),
      rba("h5","monthly",{GLFSURSA:[["unemployment-rate"]],GLFSPRSA:[["participation-rate"]],GLFSEPTSA:[["employment-change",1,1000]],GLFSEPFSA:[["full-time-employment-change",1,1000]]}),
      rba("h1","quarterly",{GGDPCVGDP:[["gdp-qoq",3]],GGDPCVGDPY:[["gdp-yoy"]]}),
      fred("au","XTNTVA01AUM664S","monthly",["trade-balance"])
    ],
    nz:[
      inflation("nz"),
      async()=>[series("nz-cpi-qoq","BIS · CPI index",change(await bisValues("LONG_CPI","nz",true),3),"quarterly")],policy("nz","rbnz-rate"),
      fred("nz","LRUNTTTTNZQ156S","quarterly",["unemployment-rate"]),
      fred("nz","LFEMTTTTNZQ647S","quarterly",["employment-change-qoq",3]),
      fred("nz","SLRTTO01NZQ657S","quarterly",["retail-sales-qoq"]),
      fred("nz","LRACTTTTNZQ156S","quarterly",["participation-rate"]),
      fred("nz","XTNTVA01NZM664N","monthly",["trade-balance"]),
      nzGrowth
    ],
    jp:[
      inflation("jp"),policy("jp","boj-rate"),
      fred("jp","NGDPRSAXDCJPQ","quarterly",["gdp-qoq",3],["gdp-yoy",12]),
      fred("jp","LRUNTTTTJPM156S","monthly",["unemployment-rate"]),
      fred("jp","JPNPRINTO01GYSAM","monthly",["industrial-production-yoy"]),
      fred("jp","JPNSLRTTO01GPSAM","monthly",["retail-sales-mom"]),
      fred("jp","JPNPRINTO01GPSAM","monthly",["industrial-production-mom"]),
      fred("jp","JPNSLRTTO01GYSAM","monthly",["retail-sales-yoy"]),
      fred("jp","XTNTVA01JPM664S","monthly",["trade-balance"])
    ],
    ch:[
      inflation("ch"),
      async()=>[series("ch-cpi-mom","BIS · CPI index",change(await bisValues("LONG_CPI","ch",true),1))],policy("ch","snb-rate"),
      fred("ch","CLVMNACSCAB1GQCH","quarterly",["gdp-qoq",3],["gdp-yoy",12]),
      fred("ch","LRUNTTTTCHQ156S","quarterly",["unemployment-rate"]),
      fred("ch","LRUNTTTTCHQ156N","quarterly",["unemployment-rate-nsa"]),
      fred("ch","PRINTO01CHQ659S","quarterly",["industrial-production-yoy"]),
      fred("ch","CHESLRTTO01GYSAM","monthly",["retail-sales-yoy"]),
      fred("ch","XTNTVA01CHM664S","monthly",["trade-balance"])
    ]
  };
}
