import { assets, loadBars } from "./feeds";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type {
  MarketContextGroupedRow,
  MarketContextPriceRow,
} from "./types";

type GetMarketContextPricesParams = {
  dateFrom: string;
  dateTo: string;
  assetClasses?: string[];
  assetCodes?: string[];
};

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export async function getMarketContextPrices({
  dateFrom,
  dateTo,
  assetClasses = [],
  assetCodes = [],
}: GetMarketContextPricesParams): Promise<MarketContextPriceRow[]> {
  const selected=assets.filter(([code,kind])=>
    (!assetClasses.length||assetClasses.includes(kind))&&(!assetCodes.length||assetCodes.includes(code)));
  const merged=new Map<string,MarketContextPriceRow>();
  const db=getSupabaseAdmin();
  const fresh=loadBars(true,selected);
  // Page in a deterministic order so the API row limit cannot drop whole markets.
  for(let offset=0;offset<50000;offset+=800){
    const {data,error}=await db.from("market_context_prices_daily")
      .select("asset_code,asset_class,yahoo_symbol,price_date,close,source,updated_at")
      .gte("price_date",dateFrom).lte("price_date",dateTo)
      .order("asset_code").order("price_date").range(offset,offset+799);
    if(error||!data?.length) break;
    for(const row of data){
      const code=row.yahoo_symbol==="^IRX"?"US3M":row.asset_code;
      const close=toNumber(row.close);
      if(!selected.some(a=>a[0]===code && a[2]===row.yahoo_symbol)||close==null||close<=0||
        [0,6].includes(new Date(row.price_date).getUTCDay())) continue;
      merged.set(code+row.price_date,{...row,asset_code:code,close});
    }
    if(data.length<800) break;
  }
  for(const {code,kind,symbol,bars} of await fresh){
    for(const {price,date,ms} of bars){
      if(date<dateFrom||date>dateTo||ms>Date.now()) continue;
      merged.set(code+date,{asset_code:code,asset_class:kind,yahoo_symbol:symbol,price_date:date,
        close:price,source:symbol==="MT5"?"MT5":"Yahoo",updated_at:new Date(ms).toISOString()});
    }
  }
  return [...merged.values()];
}

export function groupMarketContextPrices(
  rows: MarketContextPriceRow[]
): MarketContextGroupedRow[] {
  const byAsset = new Map<string, MarketContextPriceRow[]>();

  for (const row of rows) {
    const key = row.asset_code;
    const bucket = byAsset.get(key) ?? [];
    bucket.push(row);
    byAsset.set(key, bucket);
  }

  const grouped: MarketContextGroupedRow[] = [];

  for (const [assetCode, assetRows] of byAsset.entries()) {
    const sorted = [...assetRows].sort((a, b) =>
      a.price_date.localeCompare(b.price_date)
    );

    const latest = sorted[sorted.length - 1] ?? null;
    const previous = sorted.length > 1 ? sorted[sorted.length - 2] : null;

    const latestClose = latest?.close ?? null;
    const previousClose = previous?.close ?? null;

    const absoluteChange =
      latestClose != null && previousClose != null
        ? latestClose - previousClose
        : null;

    const percentChange =
      latestClose != null &&
      previousClose != null &&
      previousClose !== 0
        ? ((latestClose - previousClose) / previousClose) * 100
        : null;

    if (!latest) continue;

    grouped.push({
      asset_code: assetCode,
      asset_class: latest.asset_class,
      yahoo_symbol: latest.yahoo_symbol,
      latest_date: latest.price_date,
      latest_close: latestClose,
      previous_date: previous?.price_date ?? null,
      previous_close: previousClose,
      absolute_change: absoluteChange,
      percent_change: percentChange,
    });
  }

  return grouped.sort((a, b) => {
    if (a.asset_class !== b.asset_class) {
      return a.asset_class.localeCompare(b.asset_class);
    }
    return a.asset_code.localeCompare(b.asset_code);
  });
}
