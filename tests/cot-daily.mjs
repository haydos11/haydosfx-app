import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const src=stripTypeScriptTypes(readFileSync('lib/cot/pipeline/sync-market-prices.ts','utf8')).replace(/^import .*;/gm,'').replaceAll('export ','').replaceAll('export ','');
const load=(db,fetch)=>Function('getSupabaseAdmin','fetch','Date',src+';return {sessions,collectDaily}')(()=>db,fetch,class extends Date{static now(){return Date.parse('2026-12-31T15:00Z')}});
test('Use local sessions, reject incomplete, zero and missing values',()=>{
  const data=load().sessions({meta:{exchangeTimezoneName:'Europe/London'},timestamp:[0,1,2,3,4].map(i=>Date.parse('2026-06-01T23:00Z')/1000+i*86400),indicators:{quote:[{close:[10,null,0,15,17]}]}},'2026-06-02','2026-06-06');
  assert.deepEqual([...data],[['2026-06-02',10],['2026-06-05',15]]);
});
test('5 years then rolling 35 days, shared download, inversion, no replacement, safe retries',async()=>{
  const saved=new Map([['6J2026-12-30',5]]);
  const db={from(name){
    return {select(){return this},eq(){return this},is(){return this},gte(){return this},lt(){return this},
      data:name.endsWith('daily')?[]:name.includes('pair_map')?[{pair_code:'USDJPY',yahoo_symbol:'USDJPY=X'}]:[{symbol:'USDJPY=X',market_code:'6J',invert_price:true}],
      upsert(rows,opts){assert.ok(opts.ignoreDuplicates);let count=0;
        for(const row of rows){const key=(row.market_code??row.pair_code)+row.price_date;if(!saved.has(key)){saved.set(key,row.close);count++}}
        return {count};}}}};
  let calls=0;
  const {collectDaily}=load(db,async()=>{calls++;return {ok:true,json:()=>({chart:{result:[{meta:{exchangeTimezoneName:'UTC'},timestamp:['2026-12-29','2026-12-30','2026-12-31'].map(d=>Date.parse(d)/1000),indicators:{quote:[{close:[125,130,135]}]}}]}})}});
  const first=await collectDaily(true), second=await collectDaily(false);
  assert.equal(first.cutoff,'2021-12-31');assert.equal(second.cutoff,'2026-11-26');
  assert.equal(first.marketPricesInserted+first.fxHelperPricesInserted,3);assert.equal(second.marketPricesInserted+second.fxHelperPricesInserted,0);assert.equal(calls,2);
  assert.equal(saved.get('6J2026-12-30'),5);assert.equal(saved.get('6J2026-12-29'),1/125);assert.equal(saved.get('USDJPY2026-12-30'),130);
  assert.equal(saved.size,4);
  const failed=await load(db,async()=>({ok:false})).collectDaily(true);
  assert.equal(failed.ok,false);assert.equal(failed.failed.length,1);
});
