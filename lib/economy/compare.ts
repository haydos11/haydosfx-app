export const economies=[
 {code:"us",fx:"USD",name:"United States",color:"#62b5ff"},
 {code:"uk",fx:"GBP",name:"United Kingdom",color:"#c4a0ff"},
 {code:"eu",fx:"EUR",name:"Euro area",color:"#facc55"},
 {code:"ca",fx:"CAD",name:"Canada",color:"#fc8181"},
 {code:"au",fx:"AUD",name:"Australia",color:"#42dfaf"},
 {code:"nz",fx:"NZD",name:"New Zealand",color:"#f89951"},
 {code:"jp",fx:"JPY",name:"Japan",color:"#f58ccc"},
 {code:"ch",fx:"CHF",name:"Switzerland",color:"#5cdcea"}
];
export type Values=Record<string,number>;
export type Line={values:Values;quarterly:boolean;source:string};
export type Dataset=Record<string,Record<string,Line>>;
export type Metric={id:string;title:string;group:string;note:string;quarter?:boolean;both?:boolean;index?:boolean};
export const metrics:Metric[]=[
 {id:"cpi-yoy",title:"Headline CPI · YoY",group:"Prices",both:true,note:"Euro area uses HICP. Quarterly view averages three monthly annual rates where available. New Zealand publishes quarterly."},
 {id:"gdp-yoy",title:"Real GDP · YoY",group:"Growth",quarter:true,note:"Same quarter a year earlier. UK and Canada are estimates compounded from four quarterly changes. New Zealand uses expenditure GDP."},
 {id:"unemployment-rate",title:"Unemployment rate",group:"Labour",both:true,note:"UK rolling three-month rate is dated to the middle month. Quarterly view averages complete monthly sets and includes Swiss and New Zealand quarterly rates."},
 {id:"policy",title:"Central bank policy rate",group:"Rates",note:"Last observation in each month. US uses the target range upper bound and the euro area uses the deposit rate."},
 {id:"gdp-qoq",title:"Real GDP · QoQ",group:"Growth",quarter:true,note:"Change from the preceding quarter. All rates are non-annualised, including the US."},
 {id:"core-cpi-yoy",title:"Core CPI · YoY",group:"Prices",note:"Excludes food and energy. UK and euro area also exclude alcohol and tobacco. Japan uses the broad food and energy exclusion."},
 {id:"cpi-mom",title:"CPI · MoM (unadjusted)",group:"Prices",note:"Unadjusted monthly change. US uses the unadjusted index here, so it can differ from the seasonally adjusted US release. Euro area uses HICP."},
 {id:"participation-rate",title:"Labour force participation",group:"Labour",both:true,note:"Share of the working-age population in the labour force. Age thresholds vary. Quarterly view uses three-month averages where needed."},
 {id:"industrial-production-mom",title:"Industrial production · MoM",group:"Growth",note:"Monthly change in industrial output, seasonally adjusted."},
 {id:"retail-sales-mom",title:"Retail volume · MoM",group:"Growth",note:"Seasonally adjusted monthly volume changes. Nominal retail sales are excluded."},
 {id:"oecd-consumer",title:"Consumer confidence",group:"Surveys",index:true,note:"OECD harmonised index. The long-run average is 100."},
 {id:"oecd-business",title:"Business confidence",group:"Surveys",index:true,note:"OECD harmonised index. The long-run average is 100."}
];
export function quarter(period:string){
 return period.slice(0,4)+" Q"+Math.ceil(Number(period.slice(5,7))/3);
}
export function quarterly(values:Values,average=false){
 const groups:Record<string,number[]>={};
 for(const [month,v] of Object.entries(values))(groups[quarter(month)]??=[]).push(v);
 const out:Values={};
 for(const [q,vs] of Object.entries(groups)){
   if(average&&vs.length===3)out[q]=(vs[0]+vs[1]+vs[2])/3;
   if(!average&&vs.length===1)out[q]=vs[0];
 }
 return out;
}
export function compound(values:Values){
 const out:Values={};
 const quarters=quarterly(values);
 for(const month of Object.keys(values)){
   let total=1;
   for(let i=0;i<4;i++){
     const date=new Date(month+"-01");
     date.setUTCMonth(date.getUTCMonth()-i*3);
     const rate=quarters[quarter(date.toISOString())];
     if(rate===undefined){total=NaN;break}
     total*=1+rate/100;
   }
   if(Number.isFinite(total))out[month]=(total-1)*100;
 }
 return out;
}
export function periods(first:string,last:string,q:boolean){
 const out:string[]=[];
 const start=q?Number(first.slice(-1))*3-3:Number(first.slice(5))-1;
 const d=new Date(Date.UTC(Number(first.slice(0,4)),start,1));
 for(let i=0;i<1200;i++){
  const key=q?quarter(d.toISOString()):d.toISOString().slice(0,7);
  if(key>last)break;
  out.push(key);
  d.setUTCMonth(d.getUTCMonth()+(q?3:1));
 }
 return out;
}
