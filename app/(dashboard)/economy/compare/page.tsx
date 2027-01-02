"use client";
import {useEffect,useState,useMemo} from "react";
import type {EChartsOption,LineSeriesOption} from "echarts";
import {Maximize2,Minimize2,RotateCcw} from "lucide-react";
import SafeEChart from "@/components/charts/SafeEChart";
import {economies,metrics,periods,quarterly,type Dataset,type Metric,type Line} from "@/lib/economy/compare";

const ranges=["1Y","3Y","5Y","10Y","Max"];
const categories=["All","Prices","Growth","Labour","Rates","Surveys"];
const all=economies.map(e=>e.code);
const button="rounded-lg px-3 py-2 text-xs font-medium transition-colors ";
const style=(on:boolean)=>button+(on?"bg-violet-500/25 text-violet-100 ring-1 ring-inset ring-violet-400/50":"bg-white/[.035] text-slate-400 hover:bg-white/10");
function dateLabel(key:string){
 if(!key)return "—";
 if(key.includes(" Q"))return key.slice(5)+" "+key.slice(0,4);
 return new Date(key+"-01").toLocaleDateString("en-GB",{month:"short",year:"numeric",timeZone:"UTC"});
}
const fmt=(n:number,index=false)=>Number(n.toFixed(2))+(index?"":"%");
type Props={metric:Metric;lines:Record<string,Line>;selected:string[];range:string;common:boolean};
function Chart({metric:m,lines,selected,range,common}:Props){
 const [quarter,setQuarter]=useState(false);
 const [focus,setFocus]=useState("");
 const [big,setBig]=useState(false);
 const relevant=economies.filter(e=>selected.includes(e.code)&&lines[e.code]);
 const needsQuarter=relevant.some(e=>lines[e.code].quarterly)&&relevant.filter(e=>!lines[e.code].quarterly).length<2;
 const q=!!m.quarter||!!m.both&&(quarter||needsQuarter);
 const chart=useMemo(()=>{
   const rows=economies.filter(e=>selected.includes(e.code)&&lines[e.code]&&(q||!lines[e.code].quarterly)).map(e=>{
     const line=lines[e.code];
     const values=q?quarterly(line.values,!line.quarterly):line.values;
     const keys=Object.keys(values).sort();
     return {...e,values,first:keys[0],last:keys.at(-1)??"",source:line.source};
   }).filter(r=>r.last);
   const first=rows.map(r=>r.first).sort()[0];
   const last=rows.map(r=>r.last).sort().at(-1);
   if(!first||!last)return null;
   const axis=periods(first,last,q);
   const end=common?axis.slice().reverse().find(k=>rows.every(r=>r.values[k]!==undefined)):last;
   if(!end)return null;
   const length=range==="Max"?axis.length:parseInt(range)*(q?4:12);
   const dates=axis.slice(0,axis.indexOf(end)+1).slice(-length);
   const shown=rows.filter(r=>dates.some(k=>r.values[k]!==undefined));
   const active=shown.some(r=>r.code===focus)?focus:"";
   const series:LineSeriesOption[]=shown.map(r=>{
     const highlighted=active===r.code;
     const count=dates.filter(k=>r.values[k]!==undefined).length;
     return {name:r.fx,type:"line",step:m.id==="policy"?"end":false,smooth:false,
       connectNulls:false,showSymbol:true,showAllSymbol:true,symbol:"circle",
       symbolSize:(_v,p)=>p.dataIndex===dates.indexOf(common?end:r.last)||count===1?6:0,
       itemStyle:{color:r.color},lineStyle:{color:r.color,width:highlighted?3:1.9,opacity:active&&!highlighted ? 0.18 : 1},
       emphasis:{focus:"series"},z:highlighted?8:2,data:dates.map(k=>r.values[k]??"-")};
   });
   const option:EChartsOption={
     animation:false,grid:{left:4,right:14,top:16,bottom:8,containLabel:true},
     xAxis:{type:"category",data:dates.map(dateLabel),boundaryGap:false,axisTick:{show:false},
       axisLine:{lineStyle:{color:"#334155"}},axisLabel:{color:"#94a3b8",hideOverlap:true,interval:Math.max(0,Math.ceil(dates.length/(big?7:4))-1)}},
     yAxis:{type:"value",scale:true,splitNumber:4,axisLabel:{color:"#94a3b8",formatter:(n:number)=>fmt(n,m.index)},minInterval:.01,splitLine:{lineStyle:{color:"rgba(148,163,184,.12)"}}},
     tooltip:{trigger:"axis",confine:true,order:"valueDesc",backgroundColor:"#111827",borderColor:"#334155",textStyle:{color:"#f1f5f9",fontSize:12},
       valueFormatter:v=>v==null||v==="-"?"—":fmt(Number(v),m.index)},series
   };
   return {shown,option,end,active};
 },[m,lines,selected,range,common,q,focus,big]);
 const absent=selected.filter(code=>!chart?.shown.some(r=>r.code===code));
 // Rank the value tiles without changing chart series order or the two-economy spread.
 const ranked=chart?[...chart.shown].sort((a,b)=>{
   const av=a.values[common?chart.end:a.last];
   const bv=b.values[common?chart.end:b.last];
   return bv-av;
 }):[];
 const pair=chart?.shown.length===2?chart.shown:null;
 const delta=pair&&chart?pair[0].values[chart.end]-pair[1].values[chart.end]:NaN;
 return <article className={"min-w-0 rounded-2xl border border-white/10 bg-[#10131b] p-4 sm:p-5 "+(big?"xl:col-span-2":"")}>
  <div className="flex items-start justify-between gap-2">
   <div><h2 className="text-base font-semibold text-slate-100">{m.title}</h2>
    <p className="mt-1 text-xs text-slate-400">{q?"Quarterly":"Monthly"} · {common&&chart?dateLabel(chart.end):"Latest available"} · {chart?.shown.length??0} {chart?.shown.length===1?"economy":"economies"}</p></div>
   <div className="flex items-center gap-1">
    {m.both&&!needsQuarter&&<button className={style(q)} onClick={()=>setQuarter(!q)}>{q?"Show monthly":"Show quarterly"}</button>}
    <button aria-label={(big?"Collapse ":"Expand ")+m.title} className="rounded-md p-2 text-slate-400 hover:bg-white/10" onClick={()=>setBig(!big)}>{big?<Minimize2 size={16}/>:<Maximize2 size={16}/>}</button>
   </div>
  </div>
  {m.id==="cpi-mom"&&selected.includes("us")&&<p className="mt-2 text-xs text-slate-400">The <a className="text-violet-300 underline" href="/economy/us">US release</a> uses seasonal adjustment. This comparison uses unadjusted prices for every economy.</p>}
  {m.id==="gdp-yoy"&&selected.some(c=>c==="uk"||c==="ca")&&<p className="mt-2 text-xs text-slate-400">UK and Canadian growth estimated from four quarterly changes.</p>}
  {chart?<><div className="my-3"><SafeEChart key={String(big)} height={big?385:235} option={chart.option} notMerge/></div>
  {pair&&Number.isFinite(delta)&&<div className="mb-3 text-xs text-violet-200">{pair[0].fx} − {pair[1].fx} · {dateLabel(chart.end)} · {delta>0?"+":""}{Number(delta.toFixed(2))} {m.index?"index points":"percentage points"}</div>}
  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
   {ranked.map(r=>{
     const k=common?chart.end:r.last;
     return <button key={r.code} title={r.name+" · "+r.source} aria-pressed={chart.active===r.code}
       onClick={()=>setFocus(chart.active===r.code?"":r.code)}
       className={"rounded-lg border p-2 text-left "+(chart.active===r.code?"border-white/40 bg-white/10":"border-transparent bg-white/[.035] hover:bg-white/10")}>
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-semibold tabular-nums">
       <span style={{color:r.color}}>{r.fx}</span><span>{fmt(r.values[k],m.index)}</span>
      </div><div className="mt-1 text-[11px] text-slate-400">{dateLabel(k)}</div>
     </button>})}
  </div></>:<p className="py-10 text-sm text-slate-400">No shared period. Select Latest or change economies.</p>}
  {absent.length>0&&chart&&<div className="mt-3 text-xs text-slate-400">{absent.map(c=>economies.find(e=>e.code===c)?.fx+(lines[c]?.quarterly&&!q?" (quarterly only)":"")).join(", ")} · no matching data in this view</div>}
  <details className="mt-3 text-xs leading-5 text-slate-400"><summary className="cursor-pointer text-slate-300">Measures & sources</summary>
   <p className="my-2">{m.note}</p>
   {chart?.shown.map(r=><div key={r.code}>{r.fx} · {r.source}</div>)}
  </details>
 </article>
}

export default function ComparePage(){
 const [data,setData]=useState<Dataset>({});
 const [status,setStatus]=useState("loading");
 const [attempt,setAttempt]=useState(0);
 const [selected,setSelected]=useState(all);
 const [range,setRange]=useState("3Y");
 const [group,setGroup]=useState("All");
 const [common,setCommon]=useState(false);
 useEffect(()=>{
   const controller=new AbortController();
   fetch("/api/economy/compare",{signal:controller.signal,cache:"no-store"}).then(async r=>{
     if(!r.ok)throw Error();
     const json=await r.json();
     if(!json.data||controller.signal.aborted)return;
     setData(json.data);setStatus(json.partial?"partial":"ready");
   }).catch(()=>{if(!controller.signal.aborted)setStatus("error")});
   return ()=>controller.abort();
 },[attempt]);
 const visible=metrics.filter(m=>(group==="All"||m.group===group)&&selected.filter(code=>data[m.id]?.[code]).length>=Math.min(2,selected.length));
 return <main className="mx-auto max-w-[1540px] space-y-5 text-slate-100">
  <header><h1 className="text-2xl font-semibold tracking-tight">Compare economies</h1>
  <p className="mt-1 text-sm text-slate-400">Choose economies to overlay. Tap a value below any chart to highlight its line.</p></header>
  <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[.025] p-4">
   <div className="flex flex-wrap items-center gap-2">
    {economies.map(e=><button key={e.code} aria-label={e.name} aria-pressed={selected.includes(e.code)}
      onClick={()=>setSelected(prev=>prev.includes(e.code)?prev.length===1?prev:prev.filter(c=>c!==e.code):[...prev,e.code])}
      style={selected.includes(e.code)?{borderColor:e.color+"77",background:e.color+"15",color:e.color}:{}}
      className="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-500">{e.fx}</button>)}
    <button className={button+" text-violet-300"} onClick={()=>setSelected(all)}>All eight</button>
    <button className={button+" text-violet-300"} onClick={()=>setSelected(["us","uk"])}>US + UK</button>
    <button className={button+" text-violet-300"} onClick={()=>setSelected([selected[0]])}>Keep {economies.find(e=>e.code===selected[0])?.fx} only</button>
   </div>
   <div className="flex flex-wrap justify-between gap-3">
    <div className="flex flex-wrap gap-1">{ranges.map(r=><button key={r} className={style(range===r)} onClick={()=>setRange(r)}>{r}</button>)}</div>
    <div className="flex gap-1"><button className={style(!common)} onClick={()=>setCommon(false)}>Latest</button>
    <button className={style(common)} onClick={()=>setCommon(true)}>Same period</button></div>
   </div>
   <p className="text-xs text-slate-400">{common?"Each chart ends at the most recent period shared by its displayed economies.":"Each line ends at its latest reading. Dates may differ. Choose Same period to align each chart."}</p>
  </div>
  <div className="flex flex-wrap gap-1">{categories.map(g=><button key={g} className={style(group===g)} onClick={()=>setGroup(g)}>{g}</button>)}</div>
  {status==="loading"?<p role="status">Loading economic history…</p>:status!=="ready"&&<button className={button+" flex items-center gap-2 text-amber-300"} onClick={()=>{setStatus("loading");setAttempt(n=>n+1)}}><RotateCcw size={14}/> Some sources are unavailable. Retry</button>}
  {selected.length>1&&visible.length>0&&<p className="text-xs text-slate-400">Showing {visible.length} indicators shared by at least two selected economies.</p>}
  <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">{visible.map(m=><Chart key={m.id} metric={m} lines={data[m.id]} range={range} selected={selected} common={common}/>)}</div>
  {!visible.length&&status==="ready"&&<p>No matching indicators for this selection. Add an economy or select another category.</p>}
 </main>
}

