import { publication } from "../periods";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { yahooCotClose as yahooCloseOn, inv } from "@/lib/pricing/yahoo";

type PriceMapRow = {
  market_code: string;
  market_name: string | null;
  symbol: string;
  invert_price: boolean;
  price_multiplier: number | null;
  is_active: boolean;
};

type FxIndexPairMapRow = {
  pair_code: string;
  yahoo_symbol: string;
  base_ccy: string;
  quote_ccy: string;
  is_active: boolean;
};

type CotDateRow = {
  market_code: string;
  report_date: string;
};

type ExistingPriceRow = {
  market_code: string;
  price_date: string;
};

type ExistingFxIndexPriceRow = {
  pair_code: string;
  price_date: string;
};

type InsertRow = {
  market_code: string;
  price_date: string;
  close: number | null;
  source: string;
  updated_at: string;
};

type FxIndexInsertRow = {
  pair_code: string;
  price_date: string;
  close: number | null;
  source: string;
  updated_at: string;
};

export type SyncCotMarketPricesResult = {
  ok: boolean;
  marketPricesInserted: number;
  fxHelperPricesInserted: number;
  cutoff: string;
  failed?:string[];
  sparse?:string[];
  observations?:number;
  targets?:number;
  endExclusive?:string;
};

function cutoffDate(years: number): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
}

function cutoffRecent(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function byMarketThenDateAsc(a: CotDateRow, b: CotDateRow): number {
  if (a.market_code < b.market_code) return -1;
  if (a.market_code > b.market_code) return 1;
  return String(a.report_date).localeCompare(String(b.report_date));
}

function isoDate(input: string): string {
  return String(input).slice(0, 10);
}



function applyPriceRules(
  rawClose: number | null,
  mapping: PriceMapRow
): number | null {
  if (rawClose == null) return null;

  let close: number | null = rawClose;

  if (mapping.invert_price) {
    close = inv(close);
  }

  if (close == null) return null;

  if (
    mapping.price_multiplier != null &&
    Number.isFinite(Number(mapping.price_multiplier))
  ) {
    close = close * Number(mapping.price_multiplier);
  }

  return Number.isFinite(close) ? close : null;
}

async function fetchAllCotDates(
  marketCodes: string[],
  minDate: string
): Promise<CotDateRow[]> {
  const supabase = getSupabaseAdmin();
  const pageSize = 1000;
  let from = 0;
  let done = false;
  const allRows: CotDateRow[] = [];

  while (!done) {
    const to = from + pageSize - 1;

    const { data, error } = await supabase
      .from("cot_reports")
      .select("market_code, report_date")
      .in("market_code", marketCodes)
      .gte("report_date", minDate)
      .order("market_code", { ascending: true })
      .order("report_date", { ascending: true })
      .range(from, to);

    if (error) {
      throw new Error(`Failed to load COT report dates: ${error.message}`);
    }

    const rows = (data ?? []) as CotDateRow[];
    allRows.push(...rows);

    if (rows.length < pageSize) {
      done = true;
    } else {
      from += pageSize;
    }
  }

  return allRows;
}

async function fetchAllExistingPrices(
  marketCodes: string[],
  minDate: string
): Promise<ExistingPriceRow[]> {
  const supabase = getSupabaseAdmin();
  const pageSize = 1000;
  let from = 0;
  let done = false;
  const allRows: ExistingPriceRow[] = [];

  while (!done) {
    const to = from + pageSize - 1;

    const { data, error } = await supabase
      .from("cot_market_prices_daily")
      .select("market_code, price_date").not("close","is",null).order("market_code").order("price_date")
      .in("market_code", marketCodes)
      .gte("price_date", minDate)
      .range(from, to);

    if (error) {
      throw new Error(
        `Failed to load existing market prices: ${error.message}`
      );
    }

    const rows = (data ?? []) as ExistingPriceRow[];
    allRows.push(...rows);

    if (rows.length < pageSize) {
      done = true;
    } else {
      from += pageSize;
    }
  }

  return allRows;
}

async function fetchAllFxIndexPairMaps(): Promise<FxIndexPairMapRow[]> {
  const supabase = getSupabaseAdmin();

  const { data, error } = await supabase
    .from("cot_fx_index_pair_map")
    .select("pair_code, yahoo_symbol, base_ccy, quote_ccy, is_active")
    .eq("is_active", true)
    .order("pair_code", { ascending: true });

  if (error) {
    throw new Error(`Failed to load FX index pair map: ${error.message}`);
  }

  return (data ?? []) as FxIndexPairMapRow[];
}

async function fetchAllExistingFxIndexPrices(
  pairCodes: string[],
  minDate: string
): Promise<ExistingFxIndexPriceRow[]> {
  const supabase = getSupabaseAdmin();
  const pageSize = 1000;
  let from = 0;
  let done = false;
  const allRows: ExistingFxIndexPriceRow[] = [];

  while (!done) {
    const to = from + pageSize - 1;

    const { data, error } = await supabase
      .from("cot_fx_index_prices_daily")
      .select("pair_code, price_date").not("close","is",null).order("pair_code").order("price_date")
      .in("pair_code", pairCodes)
      .gte("price_date", minDate)
      .range(from, to);

    if (error) {
      throw new Error(
        `Failed to load existing FX index prices: ${error.message}`
      );
    }

    const rows = (data ?? []) as ExistingFxIndexPriceRow[];
    allRows.push(...rows);

    if (rows.length < pageSize) {
      done = true;
    } else {
      from += pageSize;
    }
  }

  return allRows;
}

export async function syncCotMarketPrices(
  mode: "full" | "recent" | "five-years" = "recent"
): Promise<SyncCotMarketPricesResult> {
  const supabase = getSupabaseAdmin();

  if(mode!=="full")return collectDaily(mode==="five-years");
  // Preserve the legacy ten-year COT-only rebuild for existing manual callers.
  const cutoff = cutoffDate(10);

  console.log(`[price-sync] mode=${mode} cutoff=${cutoff}`);

  const { data: maps, error: mapsError } = await supabase
    .from("cot_market_price_map")
    .select(
      "market_code, market_name, symbol, invert_price, price_multiplier, is_active"
    )
    .eq("is_active", true)
    .order("market_code", { ascending: true });

  if (mapsError) {
    throw new Error(`Failed to load cot_market_price_map: ${mapsError.message}`);
  }

  const mapRows = (maps ?? []) as PriceMapRow[];

  if (!mapRows.length) {
    console.log("[price-sync] No active price mappings found.");
    return {
      ok: true,
      marketPricesInserted: 0,
      fxHelperPricesInserted: 0,
      cutoff,
    };
  }

  const fxIndexPairRows = await fetchAllFxIndexPairMaps();

  console.log(
    `[price-sync] Loaded ${mapRows.length} active market mappings.`
  );
  console.log(
    `[price-sync] Loaded ${fxIndexPairRows.length} active FX index pairs.`
  );

  const marketCodes = mapRows.map((m) => m.market_code);
  const allDates = await fetchAllCotDates(marketCodes, cutoff);

  if (!allDates.length) {
    console.log("[price-sync] No COT report dates found for mapped markets.");
    return {
      ok: true,
      marketPricesInserted: 0,
      fxHelperPricesInserted: 0,
      cutoff,
    };
  }

  const dateRows = allDates.slice().sort(byMarketThenDateAsc);

  console.log(
    `[price-sync] Using ${dateRows.length} recent COT rows (cutoff ${cutoff}).`
  );

  const existingPrices = await fetchAllExistingPrices(marketCodes, cutoff);
  const existingSet = new Set(
    existingPrices.map((r) => `${r.market_code}__${isoDate(r.price_date)}`)
  );

  const pairCodes = fxIndexPairRows.map((p) => p.pair_code);
  const existingFxIndexPrices = await fetchAllExistingFxIndexPrices(
    pairCodes,
    cutoff
  );
  const existingFxIndexSet = new Set(
    existingFxIndexPrices.map((r) => `${r.pair_code}__${isoDate(r.price_date)}`)
  );

  const mapByCode = new Map<string, PriceMapRow>(
    mapRows.map((m) => [m.market_code, m])
  );

  const marketPriceRowsToInsert: InsertRow[] = [];
  const fxIndexRowsToInsert: FxIndexInsertRow[] = [];

  const neededFxDates = new Set<string>();

  let currentMarket: string | null = null;
  let fetchedReportForCurrentMarket = 0;
  let fetchedReleaseForCurrentMarket = 0;
  let skippedReportForCurrentMarket = 0;
  let skippedReleaseForCurrentMarket = 0;

  for (const row of dateRows) {
    if (currentMarket !== row.market_code) {
      if (currentMarket !== null) {
        console.log(
          `[price-sync] Finished ${currentMarket}: fetched report=${fetchedReportForCurrentMarket}, fetched release=${fetchedReleaseForCurrentMarket}, skipped report=${skippedReportForCurrentMarket}, skipped release=${skippedReleaseForCurrentMarket}`
        );
      }

      currentMarket = row.market_code;
      fetchedReportForCurrentMarket = 0;
      fetchedReleaseForCurrentMarket = 0;
      skippedReportForCurrentMarket = 0;
      skippedReleaseForCurrentMarket = 0;

      const mapping = mapByCode.get(row.market_code);
      console.log(
        `[price-sync] Starting ${row.market_code} (${mapping?.symbol ?? "NO_SYMBOL"})...`
      );
    }

    const mapping = mapByCode.get(row.market_code);
    if (!mapping) continue;

    const reportDate = isoDate(row.report_date);
    const releaseDate = publication(reportDate);

    neededFxDates.add(reportDate);
    if(releaseDate<=cutoffRecent(0)) neededFxDates.add(releaseDate);

    const reportKey = `${row.market_code}__${reportDate}`;
    const releaseKey = `${row.market_code}__${releaseDate}`;

    const updatedAt = new Date().toISOString();

    if (existingSet.has(reportKey)) {
      skippedReportForCurrentMarket += 1;
    } else {
      const rawReportClose = await yahooCloseOn(mapping.symbol, reportDate);
      const reportClose = applyPriceRules(rawReportClose, mapping);

      if (reportClose!=null) marketPriceRowsToInsert.push({
        market_code: row.market_code,
        price_date: reportDate,
        close: reportClose,
        source: "yahoo",
        updated_at: updatedAt,
      });

      existingSet.add(reportKey);
      fetchedReportForCurrentMarket += 1;

      console.log(
        `[price-sync] Fetched REPORT ${row.market_code} ${reportDate} ${mapping.symbol} -> ${reportClose ?? "null"}`
      );
    }

    if(releaseDate>cutoffRecent(0)) continue;
    if (existingSet.has(releaseKey)) {
      skippedReleaseForCurrentMarket += 1;
    } else {
      const rawReleaseClose = await yahooCloseOn(mapping.symbol, releaseDate);
      const releaseClose = applyPriceRules(rawReleaseClose, mapping);

      if (releaseClose!=null) marketPriceRowsToInsert.push({
        market_code: row.market_code,
        price_date: releaseDate,
        close: releaseClose,
        source: "yahoo_release",
        updated_at: updatedAt,
      });

      existingSet.add(releaseKey);
      fetchedReleaseForCurrentMarket += 1;

      console.log(
        `[price-sync] Fetched RELEASE ${row.market_code} ${releaseDate} ${mapping.symbol} -> ${releaseClose ?? "null"}`
      );
    }
  }

  if (currentMarket !== null) {
    console.log(
      `[price-sync] Finished ${currentMarket}: fetched report=${fetchedReportForCurrentMarket}, fetched release=${fetchedReleaseForCurrentMarket}, skipped report=${skippedReportForCurrentMarket}, skipped release=${skippedReleaseForCurrentMarket}`
    );
  }

  const fxDatesSorted = [...neededFxDates].sort();

  console.log(
    `[price-sync] Need FX helper prices for ${fxDatesSorted.length} unique dates across ${fxIndexPairRows.length} pairs.`
  );

  for (const pair of fxIndexPairRows) {
    let fetchedForPair = 0;
    let skippedForPair = 0;

    console.log(
      `[price-sync] Starting FX helper ${pair.pair_code} (${pair.yahoo_symbol})...`
    );

    for (const priceDate of fxDatesSorted) {
      const key = `${pair.pair_code}__${priceDate}`;
      if (existingFxIndexSet.has(key)) {
        skippedForPair += 1;
        continue;
      }

      const close = await yahooCloseOn(pair.yahoo_symbol, priceDate);

      if(close!=null) fxIndexRowsToInsert.push({
        pair_code: pair.pair_code,
        price_date: priceDate,
        close,
        source: "yahoo",
        updated_at: new Date().toISOString(),
      });

      existingFxIndexSet.add(key);
      fetchedForPair += 1;

      console.log(
        `[price-sync] Fetched FX HELPER ${pair.pair_code} ${priceDate} ${pair.yahoo_symbol} -> ${close ?? "null"}`
      );
    }

    console.log(
      `[price-sync] Finished FX helper ${pair.pair_code}: fetched=${fetchedForPair}, skipped=${skippedForPair}`
    );
  }

  const chunkSize = 250;

  if (marketPriceRowsToInsert.length) {
    let inserted = 0;

    for (let i = 0; i < marketPriceRowsToInsert.length; i += chunkSize) {
      const chunk = marketPriceRowsToInsert.slice(i, i + chunkSize);

      const { error: upsertError } = await supabase
        .from("cot_market_prices_daily")
        .upsert(chunk, {
          onConflict: "market_code,price_date",
        });

      if (upsertError) {
        throw new Error(
          `Failed to upsert market prices: ${upsertError.message}`
        );
      }

      inserted += chunk.length;
      console.log(
        `[price-sync] Upserted ${inserted}/${marketPriceRowsToInsert.length} rows into cot_market_prices_daily`
      );
    }
  } else {
    console.log("[price-sync] No new rows for cot_market_prices_daily");
  }

  if (fxIndexRowsToInsert.length) {
    let insertedFx = 0;

    for (let i = 0; i < fxIndexRowsToInsert.length; i += chunkSize) {
      const chunk = fxIndexRowsToInsert.slice(i, i + chunkSize);

      const { error: upsertError } = await supabase
        .from("cot_fx_index_prices_daily")
        .upsert(chunk, {
          onConflict: "pair_code,price_date",
        });

      if (upsertError) {
        throw new Error(
          `Failed to upsert FX index prices: ${upsertError.message}`
        );
      }

      insertedFx += chunk.length;
      console.log(
        `[price-sync] Upserted ${insertedFx}/${fxIndexRowsToInsert.length} rows into cot_fx_index_prices_daily`
      );
    }
  } else {
    console.log("[price-sync] No new rows for cot_fx_index_prices_daily");
  }

  console.log(
    `[price-sync] Done. Upserted ${marketPriceRowsToInsert.length} market prices and ${fxIndexRowsToInsert.length} FX helper prices.`
  );

  return {
    ok: true,
    marketPricesInserted: marketPriceRowsToInsert.length,
    fxHelperPricesInserted: fxIndexRowsToInsert.length,
    cutoff,
  };
}

type Series = {meta?:{exchangeTimezoneName?:string},timestamp?:number[],
  indicators?:{quote?:{close?:(number|null)[]}[]}};
const day=86400000;
const iso=(time:number)=>new Date(time).toISOString().slice(0,10);

export function sessions(series:Series,start:string,end:string){
  const tz=series.meta?.exchangeTimezoneName;
  if(!tz) throw Error("No exchange time zone");
  const calendar=new Intl.DateTimeFormat("sv-SE",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit"});
  const prices=new Map<string,number>();
  const closes=series.indicators?.quote?.[0]?.close;
  series.timestamp?.forEach((ts,i)=>{
    const close=closes?.[i];
    if(!Number.isFinite(ts)||close==null||!Number.isFinite(close)||close===0)return;
    const date=calendar.format(ts*1000);
    if(date>=start && date<end)prices.set(date,close);
  });
  return prices;
}

async function download(symbol:string,start:string,end:string,split=true):Promise<Map<string,number>>{
  const params=new URLSearchParams({interval:"1d",period1:String((Date.parse(start)-day)/1000),
    period2:String(Date.parse(end)/1000)});
  const errors:string[]=[];
  const long=Date.parse(end)-Date.parse(start)>366*day;
  const urls=["query1","query2"].map(host=>[host,params.toString()]);
  if(split)urls.push(["query1","interval=1d&range="+(long?"5y":"3mo")]);
  for(const [host,query] of urls){
    try {
      const response=await fetch("https://"+host+".finance.yahoo.com/v8/finance/chart/"+encodeURIComponent(symbol)+"?"+query,
        {cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"User-Agent":"Mozilla/5.0"}});
      if(!response.ok){errors.push("HTTP "+response.status);continue;}
      const series=(await response.json()).chart?.result?.[0];
      if(series){
        if(symbol==="CC=F" && !series.meta?.exchangeTimezoneName)
          series.meta={exchangeTimezoneName:"America/New_York"};
        const values=sessions(series,start,end);
        if(values.size)return values;
      }
      errors.push("empty");
    } catch(e) { errors.push(e instanceof Error?e.name:"network"); }
  }
  // Some contracts reject long chart queries. Require every slice to succeed.
  if(long && split){
    const result=new Map<string,number>();
    for(let cursor=Date.parse(start);cursor<Date.parse(end);cursor+=365*day){
      const stop=Math.min(cursor+365*day,Date.parse(end));
      if(Date.parse(end)-stop<14*day){
        const part=await download(symbol,iso(cursor),end,false);
        part.forEach((v,k)=>result.set(k,v));
        break;
      }
      const part=await download(symbol,iso(cursor),iso(stop),false);
      part.forEach((v,k)=>result.set(k,v));
    }
    return result;
  }
  throw Error("No daily data "+start+" "+errors.join(","));
}

type Target={symbol:string,code:string,fx:boolean,invert:boolean,multiplier:number};
export async function collectDaily(history:boolean){
  const db=getSupabaseAdmin();
  const today=iso(Date.now());
  const boundary=new Date(today);
  if(history)boundary.setUTCFullYear(boundary.getUTCFullYear()-5);
  else boundary.setUTCDate(boundary.getUTCDate()-35);
  const start=iso(boundary.getTime());
  const [markets,pairs]=await Promise.all([
    db.from("cot_market_price_map").select("market_code,symbol,invert_price,price_multiplier").eq("is_active",true),
    db.from("cot_fx_index_pair_map").select("pair_code,yahoo_symbol").eq("is_active",true)
  ]);
  if(!markets.data?.length||!pairs.data?.length)throw Error("Missing price mappings");
  const targets:Target[]=[
    ...markets.data.map(m=>({symbol:m.symbol,code:m.market_code,fx:false,invert:m.invert_price,multiplier:Number(m.price_multiplier??1)})),
    ...pairs.data.map(p=>({symbol:p.yahoo_symbol,code:p.pair_code,fx:true,invert:false,multiplier:1}))
  ];
  const queue=Array.from(new Set(targets.map(t=>t.symbol)));
  const failed:string[]=[], sparse:string[]=[];
  let marketPricesInserted=0,fxHelperPricesInserted=0,observations=0;
  async function worker(){
    while(queue.length){
      const symbol=queue.shift()!;
      try{
        const values=await download(symbol,start,today);
        if(values.size<(history?1100:15))sparse.push(symbol);
        for(const t of targets.filter(t=>t.symbol===symbol)){
          const table=t.fx?"cot_fx_index_prices_daily":"cot_market_prices_daily";
          const key=t.fx?"pair_code":"market_code";
          const rows=Array.from(values,([price_date,raw])=>({
            [key]:t.code,price_date,close:(t.invert?1/raw:raw)*t.multiplier,source:"yahoo",updated_at:new Date().toISOString()
          }));
          observations+=rows.length;
          for(let i=0;i<rows.length;i+=400){
            const {error,count}=await db.from(table).upsert(rows.slice(i,i+400),
              {onConflict:key+",price_date",ignoreDuplicates:true,count:"exact"});
            if(error)throw Error("Save failed "+error.code);
            if(t.fx)fxHelperPricesInserted+=count??0;
            else marketPricesInserted+=count??0;
          }
          // An old null placeholder occupies the same unique key as a genuine close.
          const missing=await db.from(table).select("price_date").eq(key,t.code).is("close",null)
            .gte("price_date",start).lt("price_date",today);
          if(missing.error)throw Error("Read failed "+missing.error.code);
          for(const item of missing.data){
            const row=rows.find(r=>r.price_date===item.price_date);
            if(!row)continue;
            const patch=await db.from(table).update({close:row.close,source:row.source,updated_at:row.updated_at})
              .eq(key,t.code).eq("price_date",row.price_date).is("close",null);
            if(patch.error)throw Error("Repair failed "+patch.error.code);
          }
        }
      }catch(e){failed.push(symbol+" "+(e instanceof Error?e.message:"failed"));}
    }
  }
  await Promise.all(Array.from({length:4},worker));
  return {ok:failed.length===0,cutoff:start,endExclusive:today,targets:targets.length,observations,marketPricesInserted,fxHelperPricesInserted,failed,sparse};
}

