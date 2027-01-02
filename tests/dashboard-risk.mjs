import {registerHooks} from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
registerHooks({resolve(id,ctx,next){return next(["./risk","./intraday"].includes(id)?id+".ts":id,ctx)}});
const {dashboardRisk}=await import("../lib/market-research/dashboard.ts");
const {lab}=await import("../lib/market-research/intraday.ts");
const now=Date.parse("2026-12-31T16:00:00Z");
const data=(moves)=>Object.entries(moves).map(([code,v])=>({code,kind:"index",symbol:code,
 bars:Array.from({length:18},(_,i)=>({ms:now-(17-i)*300000,price:100+i*v/12}))}));
for(const [regime,moves] of Object.entries({
 strong_risk_on:{SPX:1,NDX:1,VIX:-5,AUDJPY:1},strong_risk_off:{SPX:-1,NDX:-1,VIX:5,AUDJPY:-1},
 quiet:{SPX:0,NDX:0,VIX:0},divergent:{SPX:.16,NDX:.16,VIX:2.24}
})) test(regime,()=>{
 const s=data({...moves,WTI:15});
 const r=dashboardRisk(s,now), ref=lab(s,now).snapshot;
 assert.equal(r.regime,regime);
 assert.equal(r.score,Math.round(50+ref.score*18));
 assert.equal(r.fallback,false);
 assert.equal(r.context[0].code,"WTI");
 assert.equal(r.rows.length,Object.keys(moves).length);
 assert.ok(r.rows.every((x,i)=>!i||r.rows[i-1].position>=x.position));
});
test("late isolated market cannot make old readings current",()=>{
 const s=data({SPX:1,NDX:1,VIX:-3});
 s[0].bars.push({ms:now+3600000,price:101});
 const r=dashboardRisk(s,now+7200000);
 assert.equal(r.ts,new Date(now).toISOString());
 assert.equal(r.fallback,true);
 assert.equal(dashboardRisk(s,now+100*3600000).ok,false);
 assert.equal(dashboardRisk(s.slice(0,2),now).ok,false);
});
