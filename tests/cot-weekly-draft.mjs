// node --experimental-strip-types --test tests/cot-weekly-draft.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import * as plan from '../lib/cot/weekly-plan.ts';
import * as inputs from '../lib/cot/weekly-input.ts';

test('COT draft resumes partial runs and never posts', async () => {
  const date = new Date().toISOString().slice(0,10);
  const rows = plan.currencies.map((code,i)=>({
    code, name:code, market_code:plan.contracts[i], group:'FX', date,
    prevNet:20, netContracts:i*100, weeklyChange:i-3, usdDirectional:500, prevUsdDirectional:350,
    netPctOi:10, longPct:55, shortPct:45, reportPrice:1, releasePrice:1.01, movePct:1,
    positionBias:'Bullish', sentiment:'Increasing Bullish'
  }));
  const source=stripTypeScriptTypes(readFileSync(new URL('../app/api/cron/cot-draft/route.ts', import.meta.url),'utf8'));
  assert.doesNotMatch(source,/postDigestToDiscord|WEBHOOK_URL/);
  let completed=[], draft=null, calls=0, digests=0;
  const query={select:()=>query,in:()=>query,eq:()=>query,lt:()=>query,order:()=>query,limit:()=>({data:[{report_date:date}]})};
  const deps={...plan,...inputs,NextResponse:Response,NextRequest:Request,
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
      assert.equal(body.inputSnapshot.latestDate,date);
      calls++;
      if (calls===2) return Response.json({ok:false});
      completed.push({asset_code:body.code,result_text:'saved'});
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
  await run('AUD');
  await run('CAD');
  assert.equal(calls,8);
  assert.equal((await (await run('digest')).json()).done,true);
  await run('digest');
  assert.equal(digests,1);
});
