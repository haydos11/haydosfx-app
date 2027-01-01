// Equal weight per equity region. Scales are percentage moves, not forecasts.
const groups = [
  {name:"Equities", weight:40, regions:[["SPX","NDX","SPY","QQQ"],["GER40","FRA40","UK100"],["JP225","AUS200"]], scale:1},
  {name:"FX", weight:25, regions:[["AUDJPY","EURCHF"]], scale:0.65},
  {name:"Volatility", weight:20, regions:[["VIX"]], scale:-7},
  {name:"Copper", weight:15, regions:[["COPPER"]], scale:1.5},
];
const mean = (n:number[]) => n.reduce((a,b)=>a+b,0)/n.length;
export const signed = (n:number) => (n>0?"+":"")+n.toFixed(2);
export function assess(changes: Record<string,number|null>, horizon=1) {
  const signals:Record<string,number> = {};
  const families = groups.flatMap(({name,weight,regions,scale})=>{
    const values = regions.flatMap(region=>{
      const numbers = region.flatMap(code=>{
        const move=changes[code];
        if(move==null || !Number.isFinite(move)) return [];
        const value=Math.max(-1, Math.min(1,move/(scale*horizon)));
        signals[code]=value;
        return [value];
      });
      return numbers.length ? [mean(numbers)] : [];
    });
    return values.length ? [{name,weight,value:mean(values)}] : [];
  });
  const drivers=Object.entries(signals).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]));
  const weight=families.reduce((s,f)=>s+f.weight,0);
  const enough=weight>=50 && families.length>=2 && drivers.length>=3;
  const score=enough ? families.reduce((s,f)=>s+f.weight*f.value,0)/weight : null;
  const magnitude=Math.abs(score??0);
  const sides=families.map(f=>f.value);
  const split=Math.max(...sides)>=0.2 && Math.min(...sides)<=-0.2;
  const strong=magnitude>=0.60 && families.length>=3 && !split;
  const regime=score==null?"unavailable":magnitude<0.18?
    (split || (drivers.some(([,x])=>x>=0.25)&&drivers.some(([,x])=>x<=-0.25))?"divergent":"quiet"):
    (strong?"strong_":"mild_")+(score>0?"risk_on":"risk_off");
  const label=({unavailable:"Insufficient coverage",quiet:"Muted moves",divergent:"Conflicting moves",
    strong_risk_on:"Strong risk-on",mild_risk_on:"Risk-on",strong_risk_off:"Strong risk-off",mild_risk_off:"Risk-off"} as Record<string,string>)[regime];
  const describe=([code]:[string,number])=>code+" "+signed(changes[code]!)+"%";
  const dominant=Math.sign(score||drivers[0]?.[1]||1);
  const aligned=drivers.filter(([,x])=>x*dominant>0.04);
  const opposing=drivers.filter(([,x])=>x*dominant< -0.1);
  const note=score==null?"Need three instruments across at least two groups covering half the model weight.":
    [aligned.length?"Led by "+aligned.slice(0,2).map(describe).join(" and "):"Little directional movement",
     opposing.length?"Offset by "+opposing.slice(0,2).map(describe).join(" and "):""].filter(Boolean).join(". ")+".";
  const detail=families.map(f=>f.name+" "+signed(f.value*100)).join("  ·  ");
  const breadth=sides.length?sides.filter(x=>x>=0.18).length/sides.length:0;
  return {regime,label,score,signals,families,note,detail,breadth,weight,drivers};
}

export function dailyMove(row:{latest_date:string;previous_date:string|null;percent_change:number|null},end:string){
  const age=(Date.parse(end)-Date.parse(row.latest_date))/86400000;
  const gap=(Date.parse(row.latest_date)-Date.parse(row.previous_date??""))/86400000;
  if(!(age>=0&&age<=3)) return {move:null,status:"Stale"};
  if(!(gap>0&&gap<=4)||row.percent_change==null) return {move:null,status:"Missing comparison"};
  return {move:row.percent_change,status:age?"Last available close":"Latest session"};
}
