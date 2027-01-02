// Same signed pair returns as the strength meter. Always use complete baskets.
export const fxCodes=["EUR","GBP","AUD","NZD","CAD","CHF","JPY","USD"];
export type Close={date:string;symbol:string;price:number};
type Position={report_date:string;market_code:string;net_noncommercial:number|null;long_noncommercial:number|null;short_noncommercial:number|null};
export type Strength={from:string;to:string;rank:number;basket:number;vsUsd:number|null;cross:number|null;wins:number;flow:number|null;assessment:string;watch:string|null};
export type FxReview={prior:Strength|null;week:Strength|null;month:Strength|null};
export type CurrencyRow={code:string;date:string|null;market_code:string;periods?:{report:{from:string}|null};strength?:FxReview};
const rounded=(n:number)=>Number(n.toFixed(3));
const sign=(v:number)=>Math.abs(v)<0.05?0:Math.sign(v);
const diff=(a?:number|null,b?:number|null)=>a==null||b==null?null:a-b;
export function strengthWindow(closes:Close[],from:string,to:string){
 const prices=new Map<string,Map<string,number>>();
 for(const {date,symbol,price} of closes){
   if((date!==from&&date!==to)||!Number.isFinite(price)||price<=0)continue;
   const base=symbol.slice(0,3),quote=symbol.slice(3);
   if(!fxCodes.includes(base)||!fxCodes.includes(quote)||base===quote)continue;
   const pairs=prices.get(date)??new Map<string,number>();
   if(pairs.has(symbol))return null;
   pairs.set(symbol,price);
   prices.set(date,pairs);
 }
 const start=prices.get(from),end=prices.get(to);
 if(!start||!end||from>=to)return null;
 const moves:Record<string,Record<string,number>>={};
 for(const code of fxCodes)moves[code]={};
 for(const [symbol,price] of start){
   const last=end.get(symbol);
   if(!last)continue;
   const base=symbol.slice(0,3),quote=symbol.slice(3);
   if(moves[base][quote]!=null)return null;
   const v=100*(last/price-1);
   moves[base][quote]=v;
   moves[quote][base]=-v;
 }
 if(fxCodes.some(c=>Object.keys(moves[c]).length!==7))return null;
 const avg=(xs:number[])=>rounded(xs.reduce((a,b)=>a+b,0)/xs.length);
 const lines=fxCodes.map(code=>{
   const peers=Object.entries(moves[code]).filter(([c])=>c!=="USD").map(([,v])=>v);
   return {code,from,to,basket:avg(Object.values(moves[code])),vsUsd:code==="USD"?null:rounded(moves[code].USD),
     cross:code==="USD"?null:avg(peers),wins:peers.filter(v=>v>0).length};
 });
 return lines.map(l=>({...l,rank:1+lines.filter(other=>other.basket>l.basket).length}));
}

export function attachStrength(rows:CurrencyRow[],history:Position[],closes:Close[],date:string,week:string,month:string){
 const cache=new Map<string,ReturnType<typeof strengthWindow>>();
 for(const row of rows){
   if(row.date!==date||!fxCodes.includes(row.code))continue;
   const assess=(from?:string):Strength|null=>{
     if(!from)return null;
     if(!cache.has(from))cache.set(from,strengthWindow(closes,from,date));
     const line=cache.get(from)?.find(l=>l.code===row.code);
     if(!line)return null;
     const pos=(d:string)=>history.find(h=>h.report_date===d&&h.market_code===row.market_code);
     const cur=pos(date),prev=pos(from);
     const flow=diff(cur?.net_noncommercial,prev?.net_noncommercial);
     const shorts=diff(cur?.short_noncommercial,prev?.short_noncommercial);
     const longs=diff(cur?.long_noncommercial,prev?.long_noncommercial);
     if(line.cross==null||line.vsUsd==null)return {...line,flow:null,assessment:"USD basket only",watch:null};
     const usd=sign(line.vsUsd),cross=sign(line.cross);
     const direction=flow==null?0:Math.sign(flow);
     const assessment=flow==null?"No matched COT change":!direction?"Flat COT change":
       usd===direction&&cross===direction?"Aligned vs USD and peers":
       usd===direction&&cross===-direction?"USD aligned · crosses diverge":
       usd===-direction&&cross===direction?"USD diverges · crosses aligned":
       usd===-direction&&cross===-direction?"Both diverge":
       !usd&&!cross?"Little price movement":(usd||cross)===direction?"Partial alignment":"Partial divergence";
     const net=cur?.net_noncommercial??0;
     const watch=net<0&&cross>0&&line.wins>=4?
       (usd>0&&shorts!=null&&shorts<0?"Gross shorts fell as price rose":"Net short · resilient on crosses"):
       net>0&&cross<0&&line.wins<=2?
       (usd<0&&longs!=null&&longs<0?"Gross longs fell as price fell":"Net long · weak on crosses"):null;
     return {...line,flow,assessment,watch};
   };
   row.strength={prior:assess(row.periods?.report?.from),week:assess(week),month:assess(month)};
 }
}
export function strengthDigest(rows:{code:string;strength?:FxReview}[],date:string){
 const fx=rows.filter(r=>r.code!=="USD"&&fxCodes.includes(r.code));
 const heading="**Currency strength · MT5 closes to "+date+"**";
 const fmt=(v:number|null)=>v==null?"—":(v>0?"+":"")+v.toFixed(2)+"%";
 const section=[heading,"Rank / 8 · vs USD · six-cross average · peers beaten"];
 const used=new Set<string>();
 for(const key of ["week","prior","month"] as const){
   const lines=fx.flatMap(r=>{
     const s=r.strength?.[key];
     return s&&s.to===date?[{code:r.code,...s}]:[];
   }).sort((a,b)=>a.rank-b.rank);
   const start=lines[0]?.from;
   if(!start||used.has(start)||lines.some(l=>l.from!==start))continue;
   used.add(start);
   if(used.size===1){
     section.push("From "+start,...lines.map(s=>s.code+" #"+s.rank+" · "+fmt(s.vsUsd)+" · "+fmt(s.cross)+" · "+s.wins+"/6 · "+s.assessment));
   }
   const flags=lines.filter(s=>s.watch||s.assessment.includes("diverge"))
     .sort((a,b)=>Math.abs(b.cross??0)-Math.abs(a.cross??0)).slice(0,2);
   if(flags.length)section.push("From "+start+" · "+flags.map(s=>s.code+" "+(s.watch??s.assessment)+(used.size>1?" ("+fmt(s.vsUsd)+" vs USD, "+fmt(s.cross)+" crosses)":"")).join(" / "));
 }
 return (used.size?section.join("\n"):heading+"\nNo complete matched price window.")+"\n\n";
}

export type StrengthRow={code:string;date:string|null;strength?:FxReview};
export function strengthView(rows:StrengthRow[],key:keyof FxReview){
 const fx=rows.filter(r=>fxCodes.includes(r.code));
 const lines=fx.flatMap(r=>{
   const s=r.strength?.[key];
   return s&&s.to===r.date?[{...s,code:r.code}]:[];
 }).sort((a,b)=>a.rank-b.rank);
 const first=lines[0];
 const matched=!!first&&lines.every(l=>l.from===first.from&&l.to===first.to);
 return {fx,lines,first,matched,failed:fx.length>0&&fx.every(r=>!r.strength)};
}
