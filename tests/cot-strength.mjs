import test from "node:test";
import assert from "node:assert/strict";
import {fxCodes,attachStrength,strengthWindow,strengthDigest} from "../lib/cot/fx-comparison.ts";

const from="2026-12-21",to="2026-12-28";
const closes=[];
for(const [i,a] of fxCodes.entries())for(const b of fxCodes.slice(i+1)){
 const value=c=>c==="USD"?103:c==="CAD"?101:100;
 const [base,quote]=b==="USD"&&a==="CAD"?[b,a]:[a,b];
 const symbol=base+quote;
 closes.push({symbol,date:from,price:1},{symbol,date:to,price:value(base)/value(quote)});
}
test("CAD can weaken vs USD while outperforming six crosses",()=>{
 const cad=strengthWindow(closes,from,to).find(x=>x.code==="CAD");
 assert.equal(cad.rank,2);
 assert.equal(cad.wins,6);
 assert.ok(cad.vsUsd<0&&cad.cross>0);
 assert.equal(strengthWindow(closes.slice(1),from,to),null);
 assert.equal(strengthWindow([...closes,closes[0]],from,to),null);
});
test("position delta is date matched and release data cannot leak into strength",()=>{
 const rows=[{code:"CAD",date:to,market_code:"6C",periods:{report:{from}}}];
 const history=[{market_code:"6C",report_date:from,net_noncommercial:-40},{market_code:"6C",report_date:to,net_noncommercial:-50}];
 attachStrength(rows,history,[...closes,{...closes[1],date:"2026-12-29",price:99}],to,from,"2026-11-30");
 const {week,month}=rows[0].strength;
 assert.equal(week.flow,-10);
 assert.equal(week.assessment,"USD aligned · crosses diverge");
 assert.equal(month,null);
 assert.match(strengthDigest(rows,to),/CAD #2/);
 attachStrength(rows,history.slice(1),closes,to,from,"2026-11-30");
 assert.equal(rows[0].strength.week.flow,null);
 assert.match(rows[0].strength.week.watch,/resilient/);
});
