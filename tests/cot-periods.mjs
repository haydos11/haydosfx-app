import test from 'node:test';
import assert from 'node:assert/strict';
import {comparisons,publication,shift,trailing52} from '../lib/cot/periods.ts';
import {readyWeek,contracts,currencies} from '../lib/cot/weekly-plan.ts';
import {buildSnapshotAnalysisInput,buildLeanPrompt} from '../lib/cot/weekly-input.ts';

test('unequal intervals, reversal and exact weekly baselines, independent of input order',()=>{
 const a=comparisons([{date:'2027-01-06',net:95,long:135,short:40,oi:320,usd:860},
 {date:'2026-12-30',net:70,long:120,short:50,oi:310,usd:830},
 {date:'2027-01-04',net:100,long:140,short:40,usd:900}]);
 const mon=a.get('2027-01-04'),wed=a.get('2027-01-06');
 assert.equal(mon.report.days,5);assert.equal(mon.report.weekdays,3);assert.equal(mon.week,null);
 assert.equal(wed.report.days,2);assert.equal(wed.report.weekdays,2);
 assert.equal(wed.report.net,-5);assert.equal(wed.week.net,25);
 assert.equal(wed.week.long,15);assert.equal(wed.week.short,-10);
 assert.equal(wed.week.oi,10);assert.equal(wed.report.oi,null);
 assert.equal(wed.week.usd,30);assert.equal(wed.report.usd,-40);
 const row={code:"EUR",group:"FX",periods:wed,weeklyChange:wed.week.net,date:wed.date,netContracts:95,prevNet:100};
 const input=buildSnapshotAnalysisInput(row,[row],"1y",[],[],null);
 assert.equal(input.weeklyLargeUsdChange,30);assert.match(buildLeanPrompt(input),/2026-12-30/);
});
test('transition, missing week, zero baseline, same interval, year boundary',()=>{
 const series=comparisons([{date:"2026-12-08",net:0},{date:"2026-12-14",net:5},{date:"2026-12-21",net:-3}]);
 const first=series.get('2026-12-14'); assert.equal(first.report.days,6);assert.equal(first.report.netPct,null);assert.equal(first.week,null);
 const last=series.get('2026-12-21');assert.deepEqual(last.week,last.report);assert.equal(last.week.net,-8);
 assert.equal(shift("2027-01-04",-7),"2026-12-28");
 assert.equal(publication("2026-12-08"),"2026-12-11");assert.equal(publication("2026-12-14"),"2026-12-16");
 assert.equal(publication("2026-12-28"),"2026-12-30");assert.equal(publication("2026-12-30"),"2027-01-04");
 assert.equal(publication("2027-01-06"),"2027-01-08");
});
test('52 weeks uses dates, not a chart range or 52 rows',()=>{
 const series=Array.from({length:110},(_,i)=>({date:shift("2027-12-15",-Math.floor(i/2)*7-(i%2)*2),net:i})).reverse();
 assert.equal(trailing52(series).net.length,104);
});
test('allow a missing exact week but reject inconsistent peer periods',()=>{
 const date="2027-01-06";
 const rows=currencies.map((code,i)=>({code,market_code:contracts[i],date,group:"FX",netContracts:5,prevNet:3,reportChange:2,weeklyChange:null,usdDirectional:1,prevUsdDirectional:0,periods:{report:{from:"2027-01-04"}}}));
 assert.equal(readyWeek(rows,date,Date.parse(date)),true);
 rows[2].usdDirectional=null;assert.equal(readyWeek(rows,date,Date.parse(date)),true);
 rows[1].periods.report.from="2026-12-30";assert.equal(readyWeek(rows,date,Date.parse(date)),false);
});