export type Decision={country:string;fx:string;bank:string;date:string;rate:string;bp:number;vote:string;url:string;detail?:string};
export const decisions:Decision[]=[
 {country:"uk",fx:"GBP",bank:"BoE",date:"2026-12-17",rate:"4.00",bp:0,vote:"5 hold · 4 hike",detail:"Greene, Lombardelli, Mann and Pill preferred +25 bp. The 4 Dec survey median was 4.25%. Actual minus forecast was −25 bp.",url:"https://www.bankofengland.co.uk/monetary-policy-summary-and-minutes/2026/december-2026"},
 {country:"us",fx:"USD",bank:"Fed",date:"2026-12-09",rate:"4.00–4.25",bp:25,vote:"12–0 for hike",url:"https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm"},
 {country:"eu",fx:"EUR",bank:"ECB · deposit",date:"2026-12-17",rate:"2.75",bp:25,vote:"No split recorded",url:"https://www.ecb.europa.eu/press/pr/date/2026/html/ecb.mp261217~97b834c192.en.html"},
 {country:"ca",fx:"CAD",bank:"BoC",date:"2026-12-09",rate:"2.75",bp:25,vote:"Consensus",url:"https://www.bankofcanada.ca/2026/12/fad-press-release-2026-12-09/"},
 {country:"au",fx:"AUD",bank:"RBA",date:"2026-12-08",rate:"4.85",bp:0,vote:"Unanimous hold",url:"https://www.rba.gov.au/media-releases/2026/mr-26-33.html"},
 {country:"nz",fx:"NZD",bank:"RBNZ",date:"2026-12-09",rate:"3.00",bp:25,vote:"Consensus",detail:"Further increases considered likely, with timing conditional on incoming data.",url:"https://www.rbnz.govt.nz/news-and-events/news/2026/12/ocr-increased-by-25-basis-points-to-3-percent"},
 {country:"jp",fx:"JPY",bank:"BoJ",date:"2026-12-18",rate:"1.50",bp:25,vote:"7–2 for hike",url:"https://www.boj.or.jp/en/mopo/mpmdeci/mpr_2026/k261218a.pdf"},
 {country:"ch",fx:"CHF",bank:"SNB",date:"2026-12-10",rate:"0.00",bp:0,vote:"No split recorded",url:"https://www.snb.ch/en/publications/communication/press-releases-restricted/pre_20261210"},
 {country:"uk",fx:"GBP",bank:"BoE",date:"2026-11-05",rate:"4.00",bp:25,vote:"8 hike 25 · 1 hike 50",url:"https://www.bankofengland.co.uk/monetary-policy-summary-and-minutes/2026/november-2026"}
];
export const banks=decisions.filter((d,i)=>decisions.findIndex(v=>v.country===d.country)===i);
export function policyAsOf(date:string){
 const seen=new Set<string>();
 return decisions.filter(d=>{
  const age=(Date.parse(date.slice(0,10))-Date.parse(d.date))/86400000;
  if(!(age>0&&age<=45)||seen.has(d.fx))return false;
  seen.add(d.fx);return true;
 }).map(({fx,date,rate,bp,vote})=>({fx,date,rate,bp,vote}));
}
