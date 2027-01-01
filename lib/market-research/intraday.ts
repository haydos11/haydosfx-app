import { assess, signed } from "./risk";
import type { Bar } from "./feeds";
type Series={code:string;kind:string;symbol:string;bars:Bar[]};
const minute=60000, hour=60*minute;
const iso=(ms:number)=>new Date(ms).toISOString();
function at(bars:Bar[],target:number,tolerance=10*minute){
  let lo=0, hi=bars.length;
  while(lo<hi){
    const mid=Math.floor((lo+hi)/2);
    if(bars[mid].ms<=target) lo=mid+1;
    else hi=mid;
  }
  const bar=bars[lo-1];
  return bar && target-bar.ms<=tolerance?bar:undefined;
}
function pct(end?:Bar,start?:Bar){
  return start&&end&&end.ms>start.ms&&start.price>0?(end.price/start.price-1)*100:null;
}
export function lab(series:Series[],now:number){
  const anchor=Math.max(0,...series.map(s=>at(s.bars,now,96*hour)?.ms??0));
  if(now-anchor>96*hour||!anchor) return {ok:false,error:"No recent market window. Check the price feeds."};
  function sample(t:number){
    const moves:Record<string,number|null>={};
    for(const s of series){
      const end=at(s.bars,t,25*minute);
      moves[s.code]=end?pct(end,at(s.bars,end.ms-hour,5*minute)):null;
    }
    return {moves,risk:assess(moves,0.32)};
  }
  const {moves,risk}=sample(anchor);
  const feedIssues:string[]=[];
  if(now-anchor>45*minute) feedIssues.push("Historical window · latest observation "+iso(anchor).slice(0,16)+" UTC");
  const day=Math.floor(anchor/(24*hour))*24*hour;
  const activeSession=anchor-day>=13*hour?"newyork":anchor-day>=8*hour?"london":"asia";
  const prices=series.flatMap(({code,kind,bars,symbol})=>{
    const end=at(bars,anchor,25*minute);
    if(!end){
      const last=bars.at(-1);
      feedIssues.push(code+(last?" · closed or delayed since "+iso(last.ms).slice(0,16)+" UTC":" · no bars"));
      return [];
    }
    if(moves[code]==null) feedIssues.push(code+" · no comparable hour");
    const change=(h:number)=>(end.interval??5)>h*60?null:pct(end,at(bars,end.ms-h*hour,5*minute));
    const session=(h:number,stop:number)=>{
      const start=day+h*hour;
      const until=Math.min(end.ms,day+stop*hour);
      if(until<=start) return null;
      const first=bars.find(b=>b.ms>=start);
      return first&&first.ms-start<=10*minute?pct(at(bars,until),first):null;
    };
    const sessions={asia:session(0,8),london:session(8,13),newyork:session(13,24)};
    return [{ts:iso(end.ms),asset_code:code,asset_name:code,asset_class:kind,price:end.price,source:symbol,interval:end.interval??5,
      hour_change_pct:moves[code],prev_15m_change_pct:change(.25),rolling_2h_change_pct:change(2),
      rolling_4h_change_pct:change(4),previous_day_same_time_change_pct:change(24),
      daily_change_pct:session(0,24),asia_change_pct:sessions.asia,london_change_pct:sessions.london,
      newyork_change_pct:sessions.newyork,session_change_pct:sessions[activeSession]}];
  });
  if(risk.score==null) return {ok:false,prices,error:"Insufficient coverage for "+iso(anchor).slice(0,16)+" UTC. "+risk.note+" "+feedIssues.join(" / ")};
  const ts=iso(anchor);
  const score=risk.score*50/18;
  const history=Array.from({length:25},(_,i)=>{
    const t=anchor-(24-i)*15*minute;
    const past=sample(t).risk;
    // Changing the set of open markets must not create a spurious score change.
    if(past.score==null||Object.keys(past.signals).join()!==Object.keys(risk.signals).join()) return null;
    return {ts:iso(t),score:past.score*50/18,breadth:past.breadth,regime:past.regime};
  });
  const delta=(steps:number)=>{
    const previous=history[24-steps];
    return previous?score-previous.score:null;
  };
  const components=Object.fromEntries(prices.flatMap(p=>{
    const x=risk.signals[p.asset_code];
    if(x==null) return [];
    return [[p.asset_code,{score:x*50/18,direction:x>=.18?"risk_on":x<=-.18?"risk_off":"neutral",
      hourChange:p.hour_change_pct,latestChange:p.prev_15m_change_pct,londonChange:p.london_change_pct,sessionChange:p.session_change_pct}]];
  }));
  const snapshot={ts,regime:risk.regime,score,components,breadth:risk.breadth,confidence:risk.weight/100,
    improving:(delta(1)??0)>.1,degrading:(delta(1)??0)<-.1,previous_score_change:delta(1),
    rolling_2h_score_change:delta(8),rolling_4h_score_change:delta(16),london_change_score:null,session_change_score:null,
    summary_text:risk.note};
  const sessions=["asia","london","newyork","day"] as const;
  const summaries=sessions.map(key=>{
    const field=key==="day"?"daily_change_pct":key==="asia"?"asia_change_pct":key==="london"?"london_change_pct":"newyork_change_pct";
    return [key,assess(Object.fromEntries(prices.map(p=>[p.asset_code,p[field]])),.75)] as const;
  });
  const sessionSummary={activeSession,scores:Object.fromEntries(summaries.map(([k,v])=>[k,v.score==null?null:v.score*100])),
    labels:Object.fromEntries(summaries.map(([k,v])=>[k,v.label]))};
  const sleeves:Record<string,unknown>={},sleeveHealth:Record<string,unknown>={};
  for(const [key,label,kinds] of [
    ["equities","Equities",["index"]],["fxCarry","FX",["fx"]],["vol","Volatility",["vol"]],
    ["rates","Rates and bonds",["bond","yield"]],["commodities","Copper",["commodity"]]
  ] as const){
    const ids=series.filter(s=>kinds.some(k=>k===s.kind)).map(s=>s.code);
    const seen=ids.filter(id=>moves[id]!=null);
    const family=risk.families.find(f=>f.name===label);
    const v=family?.value??0;
    const members=risk.drivers.filter(([id])=>ids.includes(id));
    const names=(sign:number)=>members.filter(([,x])=>sign*x>=.18).map(([id])=>id);
    sleeves[key]={key,label,score:v*50/18,normalized:50+v*50,
      state:v>=.6?"supportive":v>=.18?"mild_supportive":v<=-.6?"defensive":v<=-.18?"mild_defensive":"mixed",
      agreement:Math.max(names(1).length,names(-1).length)/(members.length||1),leaders:names(1),laggards:names(-1)};
    sleeveHealth[key]={key,label,state:!seen.length?"unavailable":seen.length===ids.length?"healthy":"partial",
      note:family?members.map(([id])=>id+" "+signed(moves[id]!)+"%").join(" · "):key==="rates"?
        seen.map(id=>id+" "+signed(moves[id]!)+"%").join(" · "):"No comparable hour"};
  }
  const marketCautions=risk.families.filter(f=>f.value*score<0&&Math.abs(f.value)>=.18).map(f=>f.name+" diverges ("+signed(f.value*100)+")");
  const tapeQuality=risk.regime.startsWith("strong")?(score>0?"broad_supportive":"broad_defensive"):
    risk.regime.startsWith("mild")?(score>0?"narrow_supportive":"defensive_divergence"):"mixed";
  const interpretation={sleeves,tapeQuality,sessionSummary,tradeTranslation:risk.detail,
    bestExpressions:risk.drivers.filter(([,x])=>x*score>0&&Math.abs(x)>=.18).slice(0,3).map(([id])=>id+" "+signed(moves[id]!)+"%"),
    warningFlags:[...feedIssues,...marketCautions],diagnostics:{feedIssues,marketCautions,sleeveHealth}};
  return {ok:true,snapshot,prices,history:history.filter(Boolean),interpretation};
}
