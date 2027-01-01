// Run with Node 24: node --test tests/market-research.mjs
import {registerHooks} from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import {assess,dailyMove} from "../lib/market-research/risk.ts";
registerHooks({resolve(id,ctx,next){return next(id==="./risk"?"./risk.ts":id,ctx)}});
const {lab}=await import("../lib/market-research/intraday.ts");
const moves={SPX:1,GER40:.8,JP225:.7,AUDJPY:.52,EURCHF:.45,VIX:-6,COPPER:1};
test("mirror signs and ignore contextual assets",()=>{
  const pos=assess(moves),neg=assess(Object.fromEntries(Object.entries(moves).map(([k,v])=>[k,-v])));
  assert.equal(pos.score,-neg.score);
  assert.equal(pos.regime,"strong_risk_on");
  assert.equal(neg.regime,"strong_risk_off");
  assert.equal(assess({...moves,WTI:-100,US10Y:200,XAUUSD:-50,USDJPY:-20}).score,pos.score);
});
test("duplicates in one region cannot outvote the other regions",()=>{
  assert.equal(assess({...moves,NDX:1}).score,assess(moves).score);
  assert.equal(assess({SPX:1,NDX:1,JP225:1}).score,null);
});
test("quiet, opposing, missing and invalid prices differ",()=>{
  assert.equal(assess({SPX:0,GER40:0,VIX:0}).regime,"quiet");
  assert.equal(assess({SPX:.5,GER40:.5,VIX:7}).regime,"divergent");
  assert.equal(assess({SPX:1,GER40:1,VIX:NaN,COPPER:null}).regime,"unavailable");
  assert.equal(dailyMove({latest_date:"2026-07-27",previous_date:"2026-07-24",percent_change:1},"2026-12-31").move,null);
  assert.equal(dailyMove({latest_date:"2026-12-31",previous_date:"2026-07-27",percent_change:1},"2026-12-31").move,null);
});
const t=Date.parse("2026-12-30T16:00:00Z");
const series=Object.entries(moves).map(([code,v])=>({code,kind:"index",symbol:code,bars:Array.from({length:90},(_,i)=>({ms:t-(89-i)*300000,price:100+v*i*.03}))}));
test("one hour, missing baseline, historical timestamp and no fake trend",()=>{
  const result=lab(series,t);
  assert.equal(result.snapshot.regime,"strong_risk_on");
  assert.equal(result.history.length,25);
  assert.equal(lab(series,t+120*3600000).ok,false);
  const sparse=lab(series.map(s=>({...s,bars:s.bars.slice(-13)})),t+3600000);
  assert.equal(sparse.history.length,1);
  assert.equal(sparse.snapshot.previous_score_change,null);
  assert.ok(sparse.interpretation.diagnostics.feedIssues[0].includes("Historical"));
  assert.equal(lab(series.map(s=>({...s,bars:s.bars.slice(-10)})),t).ok,false);
});
test("market dropping out blocks drift calculation",()=>{
  const partial=lab(series.map(s=>s.code==="VIX"?{...s,bars:s.bars.slice(0,-7)}:s),t);
  assert.equal(partial.snapshot.previous_score_change,null);
  assert.equal(partial.snapshot.confidence,.8);
});
