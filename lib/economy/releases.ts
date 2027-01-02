// Each published calendar entry is tied to one observation period. Never roll
// a scheduled release into a confirmed publication simply because time passed.
type Observation={date:string;released?:string;updated?:string;nextRelease?:string;firstSeen?:string};
type Source={id:string;latestDate:string|null;provider?:string;frequency?:string;refreshedAt?:string;points:Observation[]};
type Event=[string,string,string?];
const prices:Record<string,Event>={
  uk:["2026-11","2026-12-16","2027-01-20"],
  eu:["2026-11","2026-12-17","2027-01-19"],
  ca:["2026-11","2026-12-14","2027-01-18"],
  ch:["2026-11","2026-12-02","2027-01-05"],
  au:["2026-10","2026-11-25","2027-01-06"],
  auQ:["2026-09","2026-10-28","2027-01-27"],
  nz:["2026-09","2026-10-22","2027-01-27"],
  jp:["2026-11","2026-12-18","2027-01-22"],
  tokyo:["2026-12","2026-12-25","2027-01-29"]
};
// Dates published in ABS, Stats NZ, Japan Statistics Bureau and StatCan calendars.
// A schedule alone is never evidence of publication.
const scheduled:Record<string,Record<string,string>>={
  au:{"2026-11":"2027-01-27","2026-12":"2027-02-24","2027-01":"2027-03-24","2027-02":"2027-04-28"},
  auQ:{"2026-12":"2027-04-28"},
  ca:{"2026-12":"2027-02-16"},
  nz:{"2026-12":"2027-04-23","2027-03":"2027-07-29"},
  jp:{"2026-12":"2027-02-19","2027-01":"2027-03-19"},
  tokyo:{"2027-01":"2027-02-26","2027-02":"2027-03-26"}
};
function nextDate(id:string,d:string,f:string){
  if(id.includes("cpi")){
    const key=id.includes("tokyo")?"tokyo":id.startsWith("au-")&&f==="quarterly"?"auQ":id.slice(0,2);
    return scheduled[key]?.[d.slice(0,7)];
  }
  if(d==="2026-10-01"){
    if(id==="au-monthly-household-spending-mom")return "2027-01-12";
    if(id==="ca-retail-sales-mom")return "2027-01-22";
    if(id==="ca-gdp-mom"||id==="ca-gdp-yoy")return "2027-01-29";
  }
}
function announcement(id:string,frequency:string):Event|undefined{
  const country=id.slice(0,2);
  if(id.includes("cpi"))return prices[id.includes("tokyo")?"tokyo":country==="au"&&frequency==="quarterly"?"auQ":country];
  if(/^au-(unemployment|employment|participation|full-time)/.test(id))return ["2026-11","2026-12-17","2027-01-21"];
  if(id.startsWith("au-gdp-"))return ["2026-09","2026-12-02"];
  if(id.startsWith("nz-gdp-"))return ["2026-07","2026-12-17"];
  if(id==="nz-retail-sales-qoq")return ["2026-07","2026-11-23","2027-02-22"];
  if(id==="au-monthly-household-spending-mom")return ["2026-10","2026-11-30","2027-01-12"];
  if(id.startsWith("eu-retail-sales-"))return ["2026-10","2026-12-04","2027-01-08"];
  if(id==="eu-unemployment-rate")return ["2026-10","2026-12-02","2027-01-07"];
  if(id.startsWith("eu-gdp-"))return ["2026-07","2026-12-07"];
  if(/^nz-(unemployment|employment|participation)/.test(id))return ["2026-07","2026-11-04"];
  if(id==="jp-unemployment-rate")return ["2026-11","2026-12-25"];
}
const day=(s:string)=>new Date(s+"T00:00:00Z");
const fmt=(s:string)=>day(s).toLocaleDateString("en-GB",{timeZone:"UTC",day:"numeric",month:"short",year:"numeric"});
const month=(s:string)=>day(s).toLocaleDateString("en-GB",{timeZone:"UTC",month:"long",year:"numeric"});
export function describe(s:Source,now=Date.now()){
  const d=s.latestDate;
  if(!d)return null;
  const f=s.frequency??"release";
  const age=(now-Date.parse(d))/86400000;
  if(s.provider?.startsWith("FRED · ")&&f==="daily"){
    return {title:"Observed "+fmt(d),detail:"Daily reading",next:"",warning:age>7?"Check for a newer reading":""};
  }
  if(f==="report"||f==="release"||f==="daily"){
    const label=f==="report"?"Positions as of ":f==="daily"?"Rate observed ":"Released ";
    return {title:label+fmt(d),detail:f==="release"?"Reference period unavailable":"",next:"",
      warning:age>(f==="daily"?14:f==="report"?12:50)?"Check for a newer reading":""};
  }
  const q=f==="quarterly";
  const last=s.points.at(-1);
  const event=announcement(s.id,f);
  const matched=event?.[0]===d.slice(0,7);
  const released=last?.released||(matched?event?.[1]:undefined);
  const next=last?.nextRelease||(matched?event?.[2]:undefined)||nextDate(s.id,d,f);
  const date=day(d);
  const m=date.getUTCMonth();
  const y=date.getUTCFullYear();
  const ukRolling=/^uk-(unemployment|average-earnings)/.test(s.id);
  const shortMonth=(i:number)=>new Date(Date.UTC(y,i,1)).toLocaleDateString("en-GB",{timeZone:"UTC",month:"short",year:"numeric"});
  const period=q?"Q"+(Math.floor(m/3)+1)+" "+y:ukRolling?shortMonth(m-1)+" – "+shortMonth(m+1):month(d);
  if(s.provider?.startsWith("FRED · ")||s.provider?.startsWith("BLS · ")){
    const weekly=f==="weekly";
    const end=weekly?Date.parse(d):Date.UTC(y,q?Math.floor(m/3)*3+3:m+1,1);
    const lag=weekly?(s.id==="claims_continuing"?15:9):q?95:/jolts|michigan|umich/.test(s.id)?65:50;
    return {
      title:released?"Released "+fmt(released):"Release date unconfirmed",
      detail:weekly?"For week ending "+fmt(d):"For "+period,
      next:last?.updated?"Updated "+fmt(last.updated):"",
      warning:now>end+lag*86400000?"Check for a newer reading":""
    };
  }
  const end=Date.UTC(y,q?Math.floor(m/3)*3+3:m+1,1);
  const lag=s.id.includes("cpi")?32:q?95:ukRolling?90:/gdp|retail/.test(s.id)?65:50;
  const overdue=next?now>=Date.parse(next)+86400000:now>end+lag*86400000;
  const estimate=Date.UTC(y,q?Math.floor(m/3)*3+6:m+2,1)+14*86400000;
  const expected=released?Date.UTC(day(released).getUTCFullYear(),day(released).getUTCMonth()+(q?3:1),15):estimate;
  return {
    title:released?(s.id.startsWith("eu-gdp-")?"Updated ":"Released ")+fmt(released):last?.firstSeen?"First seen "+fmt(last.firstSeen):"Release date unconfirmed",
    detail:"For "+period,
    next:next?(s.id.startsWith("eu-")&&s.id.includes("cpi")?"Next final ":"Next release ")+fmt(next):
      released||s.id.includes("cpi")?"Expected "+month(new Date(expected).toISOString().slice(0,10))+" (estimate)":"",
    warning:overdue?(next?"New release due · awaiting data":"Check for a newer reading"):""
  };
}
