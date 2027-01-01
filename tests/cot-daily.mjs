import test from 'node:test';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {publication} from '../lib/cot/periods.ts';

test('Use MT5 for exact report dates, replace fallback when D1 arrives, preserve FX quote orientation',async()=>{
 const src=stripTypeScriptTypes(readFileSync('lib/cot/pipeline/sync-market-prices.ts','utf8')).replace(/^import .*;/gm,'').replaceAll('export ','');
 const report='2026-12-28', release='2026-12-30';
 const tables={
   cot_market_price_map:[{market_code:'6J',symbol:'USDJPY=X',invert_price:true}],
   cot_fx_index_pair_map:[{pair_code:'USDJPY',yahoo_symbol:'USDJPY=X'}],
   cot_reports:[{market_code:'6J',report_date:report},{market_code:'6J',report_date:release}],
   cot_market_prices_daily:[{market_code:'6J',price_date:report,source:'yahoo',close:1/145}],
   cot_fx_index_prices_daily:[],
   fx_candles:[{symbol:'USDJPY',time:report,close:150},{symbol:'USDJPY',time:'2026-12-29',close:153}]
 };
 let indexed=false;
 const db={from(table){return {data:tables[table],select(){return this},eq(k,v){if(table==='fx_candles'&&k==='symbol'&&v==='USDJPY')indexed=true;return this},order(){return this},gte(){return this},lte(){return this},in(){return this},not(){return this},range(){return this},
 upsert(rows){assert.equal(new Set(rows.map(r=>r.price_date)).size,rows.length);
 for(const row of rows){const at=this.data.findIndex(r=>r.price_date===row.price_date);if(at<0)this.data.push(row);else this.data[at]=row}return {}}}}};
 const yahoo=[];
 const sync=Function('getSupabaseAdmin','publication','yahooCloseOn','inv','Date','console',src+';return syncCotMarketPrices')(()=>db,publication,(_,date)=>{yahoo.push(date);return 155},v=>1/v,class extends Date{constructor(){super('2026-12-31T10:00:00Z')}},{log(){}});
 await sync();
 assert.ok(indexed);
 assert.deepEqual(yahoo,[release,release]);
 assert.equal(tables.cot_market_prices_daily[0].close,1/150);
 assert.equal(tables.cot_fx_index_prices_daily[0].close,150);
 tables.fx_candles.push({symbol:'USDJPY',time:release,close:159});
 await sync();
 assert.equal(tables.cot_market_prices_daily[1].close,1/159);
 assert.equal(tables.cot_fx_index_prices_daily[1].close,159);
 assert.ok(tables.cot_market_prices_daily.every(r=>r.source==='mt5'));
 const result=await sync();
 assert.equal(result.marketPricesInserted+result.fxHelperPricesInserted,0);
});
