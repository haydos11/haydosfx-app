import {strengthDigest} from "../lib/cot/fx-comparison.ts";
import {policyAsOf} from "../lib/economy/policy.ts";
import { comparisons } from '../lib/cot/periods.ts';
// node --experimental-strip-types --test tests/cot-weekly-draft.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import * as plan from '../lib/cot/weekly-plan.ts';
import * as inputs from '../lib/cot/weekly-input.ts';

test('Weekly COT resumes partial runs and delivers once', async () => {
  const date = '2027-01-06';
  const rows = plan.currencies.map((code,i)=>({
    code, name:code, market_code:plan.contracts[i], group:'FX', date,
    prevNet:20, netContracts:i*100, periods:{date,report:{from:"2027-01-04",days:2,net:i-3},week:null,target:"2026-12-30"},reportChange:i-3,weeklyChange:null, usdDirectional:500, prevUsdDirectional:350,
    netPctOi:10, longPct:55, shortPct:45, reportPrice:1, releasePrice:1.01, movePct:1,
    positionBias:'Bullish', sentiment:'Increasing Bullish'
  }));
  const source=stripTypeScriptTypes(readFileSync(new URL('../app/api/cron/cot-draft/route.ts', import.meta.url),'utf8'));
  let posts=0;
  let completed=[], draft=null, calls=0, digests=0;
  const query={select:()=>query,in:()=>query,eq:()=>query,lt:()=>({order:()=>({limit:()=>({data:[{report_date:"2027-01-04"}]})})}),order:()=>query,limit:()=>({data:[{report_date:date}]})};
  const deps={Date:{now:()=>Date.parse(date)},postDigestToDiscord:({reviewedText})=>{assert.equal(reviewedText,"Draft");posts++;draft.posted_to_discord_at=date;},...plan,...inputs,NextResponse:Response,NextRequest:Request,
    process:{env:{CRON_SECRET:'test'}},getSupabaseAdmin:()=>({from:()=>query}),
    getDigestRow:()=>draft,getCompletedAnalysesForDate:()=>completed,
    readSnapshot:()=>({rows}), generateDigest:()=>{
      digests++;
      draft={digest_text:'Review',discord_text:'Draft',status:'completed',source_row_count:completed.length};
      return {row:draft};
    }, analyze:async req=>{
      const body=await req.json();
      assert.ok(body.testPrompt.includes(body.code));
      assert.equal(body.inputSnapshot.movePct,null);
      assert.equal(body.inputSnapshot.periods.report.days,2);
      assert.equal(body.inputSnapshot.weeklyChange,null);
      assert.equal(body.inputSnapshot.latestDate,date);
      calls++;
      if (calls===2) return Response.json({ok:false});
      assert.equal(req.headers.get('authorization'),'Bearer test');
      completed.push({source:'cot_weekly_cron',asset_code:body.code,result_text:'saved'});
      return Response.json({ok:true,text:'saved'});
    }};
  const handler=Function(...Object.keys(deps),source.replace(/^import .*?;/gms,'').replaceAll('export ','')+';return POST')(...Object.values(deps));
  const run=(step,token='test',d=date)=>handler({headers:new Headers({authorization:'Bearer '+token}),nextUrl:new URL('https://example.invalid/?step='+step+'&date='+d)});
  assert.equal((await run('status','bad')).status,401);
  assert.equal((await run('AUD','test','1999-01-01')).status,409);
  rows[0].date='1999-01-01';
  assert.equal((await (await run('status')).json()).waiting,true);
  rows[0].date=date;
  for(const code of plan.currencies) await run(code);
  assert.deepEqual((await (await run('status')).json()).missing,['CAD']);
  assert.equal((await run('digest')).status,409);
  assert.equal(posts,0);
  await run('AUD');
  await run('CAD');
  assert.equal(calls,8);
  assert.equal((await (await run('digest')).json()).done,true);
  await run('digest');
  assert.equal(digests,1);
  assert.equal(posts,1);
});

test('Concurrent Discord send and uncertain second part never replay the first part', async () => {
  const src=stripTypeScriptTypes(readFileSync(new URL('../lib/cot/digest.ts',import.meta.url),'utf8'));
  const row={id:1,status:'completed',discord_text:'X'.repeat(2100)};
  let reserved=false, requests=0;
  const q={update:()=>q,eq:()=>q,is:()=>q,select:()=>q,
    maybeSingle:()=>{ if(reserved)return {data:null}; reserved=true; return {data:{id:1}}; }};
  const deps={getCotStore:()=>({from:()=>q}),getDigestRow:async()=>row,
    process:{env:{DISCORD_WEEKLY_WEBHOOK_URL:'https://example.invalid/'}},
    fetch:async url=>{assert.equal(url.searchParams.get('wait'),'true');
      if(++requests===2)throw Error('timeout');
      return Response.json({id:'part1'});}};
  const send=Function(...Object.keys(deps),src.slice(src.indexOf('function chunkDiscordMessage')).replaceAll('export ','')+';return postDigestToDiscord')(...Object.values(deps));
  const run=()=>send({analysisDate:'2027-01-05',reviewedText:row.discord_text});
  const results=await Promise.allSettled([run(),run()]);
  assert.deepEqual(results.map(r=>r.status),['rejected','rejected']);
  await assert.rejects(run(),/claimed/);
  assert.equal(requests,2);
});

test('Discord digest includes verified per-report and 7d figures even with a missing week',async()=>{
  const src=stripTypeScriptTypes(readFileSync(new URL('../lib/cot/digest.ts',import.meta.url),'utf8'));
  const segment=src.slice(src.indexOf('async function generateDigest'),src.indexOf('function chunkDiscordMessage'));
  const comparison=src.slice(src.indexOf('function buildDiscordText'),src.indexOf('export async function generateDigest'));
  const rows=plan.currencies.map(asset_code=>({asset_code,source:"cot_weekly_cron",result_text:"cached"}));
  rows.push({asset_code:"USD",source:"manual",result_text:"manual"});
  let payload;
  const db={from:()=>db,upsert:v=>{payload=v;return db},select:()=>db,single:()=>({data:payload})};
  const deps={strengthDigest,policyAsOf,getCompletedAnalysesForDate:()=>rows,getDigestRow:()=>null,
    getCotStore:()=>db,ANALYSIS_PROMPT_VERSION:"a",DIGEST_VERSION:"d",DIGEST_MODEL:"test",
    stableStringify:JSON.stringify,sha1:x=>x,process:{env:{OPENAI_API_KEY:"mock"}},TIMEOUT_MS:1000,
    callOpenAI:()=> "Summary",splitDigestSections:x=>({digestText:x})};
  const make=Function(...Object.keys(deps),comparison+segment+';return generateDigest')(...Object.values(deps));
  for(const week of [null,{net:2200}]){
    const periodRows=plan.currencies.map(code=>({code,periods:{report:{from:'2027-01-04',days:2,weekdays:2,net:-145},target:'2026-12-30',week}}));
    const {row}=await make({analysisDate:"2027-01-06",weeklyCodes:plan.currencies,periodRows,basket:{code:"USD",usdDirectional:33700000000,sentiment:"Increasing Bullish",movePct:.4345,reaction:"confirmation",periods:{report:{usd:631000000}}}});
    assert.match(row.discord_text,/Currency strength/);assert.match(row.discord_text,/Inferred USD/);assert.match(row.discord_text,/0.43% · confirmation/);assert.equal(row.source_row_count,7);
    assert.ok(row.discord_text.includes('2027-01-04 → 2027-01-06'));
    for(const code of plan.currencies)assert.ok(row.discord_text.includes(code+'  ·  Prior -145  |  7d '+(week?'+2,200':'n/a')));
  }
});

test('Crosses exclude both legs, compare weekly direction and never pad thin reports',()=>{
  const src=stripTypeScriptTypes(readFileSync(new URL('../lib/cot/digest.ts',import.meta.url),'utf8'));
  const screen=Function(src.slice(src.indexOf('function crossWatchlist'),src.indexOf('export async function generateDigest'))+';return crossWatchlist')();
  const date='2026-12-28';
  const rows=[['GBP',12501,248525],['JPY',-17046,372280],['EUR',-2600,858051],
    ['CHF',1217,98421],['CAD',-2789,321632],['NZD',1497,134218],['AUD',-275,296003]]
    .map(([code,net,oi])=>({code,periods:comparisons([{date:'2026-12-21',net:0},{date,net,oi}]).get(date)}));
  const result=screen(rows,date);
  assert.deepEqual(result.match(/(?:Long|Short) [A-Z]{6}/g),['Long GBPJPY','Short CADCHF','Short EURNZD']);
  assert.match(result,/7d same window/);
  for(const r of rows)r.periods.report.from='2026-12-23';
  rows[0].periods.week.net=-30000;
  rows[3].periods.week=null;
  const next=screen(rows,date);
  assert.match(next,/GBPJPY .*7d opposed/);
  assert.match(next,/CADCHF .*7d unavailable/);
  assert.match(next,/EURNZD .*7d aligned/);
  const thin=rows.filter(r=>r.periods.report.net<0||r.code==='GBP');
  assert.equal(screen(thin,date).match(/(?:Long|Short) [A-Z]{6}/g).length,1);
  thin[0].periods.currentOi=0;
  assert.match(screen(thin,date),/No qualifying/);
  thin[0].periods.currentOi=1e8;
  assert.match(screen([thin[0],thin.at(-1)],date),/No qualifying/);
  thin[0].periods.report.from='2026-12-20';
  assert.match(screen(thin,date),/No comparable/);
});

test('Inferred basket has seven distinct legs, signed contributions, no feedback and symmetric reactions',()=>{
  const date='2026-12-28', from='2026-12-21';
  const rows=plan.currencies.map((code,i)=>({code,date,group:'FX',usdDirectional:-100-i,periods:{report:{from,usd:-i},week:{usd:-i}}}));
  const legs=inputs.contributions(rows,date,from);
  assert.equal(legs.length,7);
  assert.equal(legs.reduce((s,c)=>s+c.prior,0),21);
  assert.equal(inputs.contributions(rows.slice(1),date,from).length,0);
  assert.equal(inputs.contributions([...rows.slice(1),rows[1]],date,from).length,0);
  for(const [d,m,label] of [[1,.2,'confirmation'],[-1,-.2,'confirmation'],[-1,.2,'fade'],[1,-.2,'fade'],[1,-.01,'neutral'],[1,null,null],[0,.8,'neutral']]){
    assert.equal(inputs.basketReaction(d,m),label);
  }
  const basket={code:'USD',group:'FX',usdDirectional:-1e9,movePct:-.2,reaction:'confirmation',periods:{report:{usd:-1e9}}};
  const scores=inputs.buildFxScores([...rows,basket]);
  assert.equal(scores.length,7);
  assert.equal(inputs.buildSyntheticUsdScore(scores,basket).reactionType,'confirmation');
});
test('MT5 geometric basket uses the correct direction and requires every close',()=>{
  const src=stripTypeScriptTypes(readFileSync(new URL('../lib/cot/pipeline/sync-market-prices.ts',import.meta.url),'utf8'));
  const index=Function(src.slice(src.indexOf('function basketIndex'),src.indexOf('async function brokerCloses'))+';return basketIndex')();
  const m=new Map(['AUDUSD','EURUSD','GBPUSD','NZDUSD','USDCAD','USDCHF','USDJPY'].map(k=>[k+'__d',1]));
  const base=index(m,'d');
  for(const k of m.keys())m.set(k,k.startsWith('USD')?1.01:1/1.01);
  assert.ok(Math.abs(index(m,'d')/base-1.01)<1e-10);
  m.delete('USDCHF__d');assert.equal(index(m,'d'),null);
});

