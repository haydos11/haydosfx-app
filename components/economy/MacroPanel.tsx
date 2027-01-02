"use client";
import {useState,useEffect} from "react";
import {banks,decisions,type Decision} from "@/lib/economy/policy";
const box="rounded-xl border border-white/10 bg-white/[0.025] p-4 space-y-3";
const link="text-violet-300 underline underline-offset-4";
const field="bg-slate-950 border border-white/20 rounded-lg p-2 text-sm";
const small="text-xs leading-5 text-slate-400";
const signed=(n:number)=>(n>0?"+":"")+n;
function DecisionRow({item:d}:{item:Decision}){
 return <div className="border-b border-white/10 py-3 last:border-0">
  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
    <strong>{d.fx} · {d.bank}</strong><span>{d.rate}%</span>
    <span className={d.bp?"text-sky-300":"text-slate-300"}>{d.bp?signed(d.bp)+" bp":"Hold"}</span>
    <span>{d.vote}</span><a className={link+" ml-auto"} href={d.url} target="_blank" rel="noreferrer">{d.date} ↗</a>
  </div>{d.detail&&<p className={small}>{d.detail}</p>}
 </div>
}
export function PolicyNote({country}:{country:string}){
 const item=banks.find(d=>d.country===country);
 return item?<section className={box+" text-sm"}>
  <div className="flex flex-wrap justify-between gap-2"><span className={small}>Reviewed meeting · historical snapshot</span>
   <a className={link} href={"/economy/macro?base="+item.fx}>Compare rates, yields & surprises →</a></div>
  <DecisionRow item={item}/>
 </section>:null;
}
const nbs="https://www.stats.gov.cn/";
const china=[
 ["Manufacturing PMI","49.5","Dec 2026","sj/sjjd/202612/t20261231_1966219.html"],
 ["Non-manufacturing activity","50.0","Dec 2026","sj/sjjd/202612/t20261231_1966219.html"],
 ["Composite output","50.4","Dec 2026","sj/sjjd/202612/t20261231_1966219.html"],
 ["CPI · YoY","0.6%","Nov 2026","english/PressRelease/202612/t20261210_1966056.html"],
 ["Industry · YoY","4.6%","Nov 2026","english/PressRelease/202612/t20261217_1966113.html"],
 ["Retail sales · YoY","0.5%","Nov 2026","english/PressRelease/202612/t20261217_1966110.html"],
 ["Real GDP · YoY","4.5%","Q3 2026","english/PressRelease/202610/t20261021_1965671.html"]
];
type Spread={date:string;a:number;b:number;bp:number};
type Dashboard={rates?:{fx:string;date:string;rate:number;changes:(number|null)[]}[];monthly:Spread[];daily:Spread[];trade:({date:string;yoy:number}|null)[]};
function SpreadRow({row,monthly=false}:{row:Spread;monthly?:boolean}){
 return <div className="grid grid-cols-4 border-t border-white/10 py-2 tabular-nums"><span>{monthly?row.date.slice(0,7):row.date}</span>
 <span>{row.a.toFixed(2)}%</span><span>{row.b.toFixed(2)}%</span><strong>{signed(row.bp)} bp</strong></div>
}
function Surprises(){
 const [raw,setRaw]=useState("2026-12-17,GBP,Bank Rate %,4,4.25,4");
 const [fx,setFx]=useState("GBP");
 const rows=raw.trim().split("\n").map(line=>line.split(",").map(s=>s.trim())).filter(r=>r.length===6&&r[1]===fx&&r[2]&&/^\d{4}-\d\d-\d\d$/.test(r[0])&&Number.isFinite(Date.parse(r[0]))&&r.slice(3).every(s=>s&&Number.isFinite(+s)));
 const unique=Array.from(new Map(rows.map(r=>[r[0]+"/"+r[2],r])).values()).sort((a,b)=>b[0].localeCompare(a[0]));
 const sample=unique.slice(0,10);
 const score=sample.reduce((sum,r)=>sum+Math.sign(+r[3]- +r[4]),0);
 return <section className={box}>
 <h2 className="text-base font-semibold">Surprise breadth · {fx}</h2>
 <p className={small}>Last 10 valid releases per currency. Percentage above forecast minus percentage below, from −100 to +100. Higher unemployment also counts as above forecast. This measures direction of surprises, not currency strength.</p>
 <div className="flex items-center gap-4"><select aria-label="Surprise currency" className={field} value={fx} onChange={e=>setFx(e.target.value)}>{banks.map(d=><option key={d.fx}>{d.fx}</option>)}</select>
 <strong>{sample.length>=5?signed(Math.round(100*score/sample.length)):"Need 5 releases"}</strong><span>{sample.length} of 10</span></div>
 {sample.map(([date,,name,actual,forecast,previous])=><div key={date+name} className="flex flex-wrap gap-x-4 border-t border-white/10 pt-2"><strong>{name}</strong><span>{date}</span><span>Actual {actual}</span><span>Forecast {forecast}</span><span>Previous {previous}</span><span>Gap {signed(Number((+actual- +forecast).toFixed(4)))}</span></div>)}
 <details><summary className="cursor-pointer text-violet-300">Enter releases for this session</summary>
 <p className={small}>Local only. Starts with the BoE example above. Paste one comma-separated release per line using the same units for each value. Invalid rows are skipped. Refresh resets entries.</p>
 <label className="block">YYYY-MM-DD, currency, indicator, actual, forecast, previous
 <textarea className={field+" w-full mt-2"} value={raw} onChange={e=>setRaw(e.target.value)} rows={5}/></label></details>
 </section>
}
export default function MacroPanel(){
 const [a,setA]=useState("GBP"),[b,setB]=useState("USD");
 const [data,setData]=useState<Dashboard|null>(null);
 useEffect(()=>{const base=new URLSearchParams(location.search).get("base");
 if(base&&banks.some(d=>d.fx===base)){setA(base);setB(base==="USD"?"GBP":"USD")}},[]);
 useEffect(()=>{
  const controller=new AbortController();
  setData(null);
  fetch("/api/economy/yields?a="+a+"&b="+b,{signal:controller.signal}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(d=>{if(!controller.signal.aborted)setData(d)}).catch(()=>{if(!controller.signal.aborted)setData({monthly:[],daily:[],trade:[null,null]})});
  return ()=>controller.abort();
 },[a,b]);
 const options=banks.map(d=><option key={d.fx}>{d.fx}</option>);
 return <div className="space-y-4 text-sm text-slate-100">
 <section className={box}>
 <h2 className="text-base font-semibold">Central bank decisions · December 2026</h2>
 <p className={small}>Reviewed snapshots. Open a date for the original statement. Consensus and undisclosed splits carry no inferred vote count.</p>
 {banks.map(d=><DecisionRow key={d.fx} item={d}/>)}
 <details><summary className="cursor-pointer text-violet-300">Previous UK vote and rate expectations</summary>
 <DecisionRow item={decisions[8]}/>
 <p className="mt-3"><a className={link} href="https://www.bankofengland.co.uk/markets/market-intelligence/survey-results/2026/market-participants-survey-results-december-2026">BoE survey · 2–4 Dec 2026</a> · Median Bank Rate for March, June and December 2027 was 4.25%, 4.50% and 4.25% respectively. These forecasts predate the hold.</p>
 <p className="mt-3"><a className={link} href="https://www.federalreserve.gov/monetarypolicy/files/fomcprojtabl20261209.pdf">Fed dot plot · 9 Dec 2026</a> · Median year-end projections for 2027, 2028 and 2029 were 4.6%, 4.1% and 3.6%. Neither series represents live market pricing.</p></details>
 </section>
 <section className={box}>
 <h2 className="text-base font-semibold">Policy rates · changes in basis points</h2>
 <p className={small}>Latest observation versus the last recorded value in each comparison month. USD uses the upper bound and EUR uses the deposit facility. Historical changes exclude forecasts.</p>
 <div className="overflow-auto"><table className="min-w-[390px] w-full text-left tabular-nums"><thead><tr>{["FX","As of","Rate","3m","6m","12m"].map(x=><th key={x}>{x}</th>)}</tr></thead>
 <tbody>{data?.rates?.map(r=><tr className="border-t border-white/10" key={r.fx}><td className="py-2">{r.fx}</td><td>{r.date}</td><td>{r.rate.toFixed(2)}%</td>{r.changes.map((v,i)=><td key={i}>{v==null?"—":signed(v)}</td>)}</tr>)}</tbody></table></div>
 {!data?.rates?.length&&<p>{data?"Rate history unavailable":"Loading…"}</p>}
 </section>
 <section className={box}>
 <h2 className="text-base font-semibold">Government bond spreads</h2>
 <div className="flex flex-wrap items-center gap-3">10Y
 <select className={field} aria-label="Base" value={a} onChange={e=>{if(e.target.value===b)setB(a);setA(e.target.value)}}>{options}</select> minus
 <select className={field} aria-label="Quote" value={b} onChange={e=>{if(e.target.value===a)setA(b);setB(e.target.value)}}>{options}</select></div>
 <p className={small}>OECD via FRED · monthly averages for matched months. Germany represents EUR. Yields include term and credit premia.</p>
 <div className="grid grid-cols-4 text-slate-400"><span>Month</span><span>{a}</span><span>{b}</span><span>Spread</span></div>
 {data?data.monthly.length?data.monthly.slice(0,1).map(row=><SpreadRow monthly key={row.date} row={row}/>):"No matched months available":"Loading…"}
 {data&&data.monthly.length>1&&<details><summary className="cursor-pointer text-violet-300">Monthly history</summary>{data.monthly.slice(1).map(row=><SpreadRow monthly key={row.date} row={row}/>)}</details>}
 <h3>2Y · USD minus CAD · FRED and Bank of Canada</h3>
 {data?data.daily.length?data.daily.map(row=><SpreadRow key={row.date} row={row}/>):"No matched days available":"Loading…"}
 </section>
 <Surprises/>
 <section className={box}><h2 className="text-base font-semibold">China · demand and activity</h2>
 <p className={small}>NBS snapshot through December 2026. Open each reading for its source. Trade updates separately via FRED, with each month shown independently.</p>
 <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
 {china.map(([name,value,period,path])=><a className="rounded-lg bg-white/5 p-3 hover:bg-white/10" href={nbs+path} key={name}>{name} ↗<strong className="block text-xl">{value}</strong><span className={small}>{period}</span></a>)}
 {["Exports","Imports"].map((name,i)=>{const t=data?.trade[i];return <div key={name} className="rounded-lg bg-white/5 p-3">{name} · YoY<strong className="block text-xl">{t?t.yoy.toFixed(1)+"%":data?"Unavailable":"…"}</strong><span className={small}>{t?.date.slice(0,7)}</span></div>})}
 </div></section></div>
}
