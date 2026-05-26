import { NextResponse } from "next/server";
import { getDataSupabaseAdmin } from "@/lib/supabase/dataAdmin";
import {
  runMeanReversionBacktest,
  type Candle,
  type MeanReversionBacktestResult,
  type MeanReversionSettings,
} from "@/lib/strategies/mean-reversion/backtest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE_SIZE = 1000;
const MAX_ROWS = 80000;
const CACHE_TTL_MS = 2 * 60 * 1000;

type BacktestPayload = {
  cacheHit: boolean;
  candleCount: number;
  results: {
    oneX: MeanReversionBacktestResult;
    twoX: MeanReversionBacktestResult;
  };
  result: MeanReversionBacktestResult;
};

type CacheEntry = {
  expiresAt: number;
  payload: BacktestPayload;
};

const cache = new Map<string, CacheEntry>();

function stringParam(url: URL, key: string, fallback: string): string {
  return url.searchParams.get(key) ?? fallback;
}

function numberParam(url: URL, key: string, fallback: number): number {
  const raw = url.searchParams.get(key);
  if (!raw) return fallback;

  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function booleanParam(url: URL, key: string, fallback: boolean): boolean {
  const raw = url.searchParams.get(key);
  if (!raw) return fallback;
  return raw === "true";
}

function cacheKey(url: URL) {
  return [
    stringParam(url, "symbol", "XAUUSD").toUpperCase(),
    stringParam(url, "timeframe", "M5").toUpperCase(),
    stringParam(url, "timezone", "Europe/London"),
    stringParam(url, "brokerTimezone", "Europe/Athens"),
    numberParam(url, "lookbackDays", 90),
    stringParam(url, "rangeStart", "02:00"),
    stringParam(url, "rangeEnd", "04:30"),
    stringParam(url, "finishTime", "17:00"),
    numberParam(url, "testOneTrigger", 1),
    numberParam(url, "testTwoTrigger", 2),
    numberParam(url, "targetMultiple", 0.5),
    numberParam(url, "stopMultiple", 0.5),
    booleanParam(url, "firstBreakoutOnly", false),
    booleanParam(url, "longOnly", false), // ✅ added to cache
  ].join("|");
}

async function fetchCandles(
  settings: MeanReversionSettings,
  lookbackDays: number
) {
  const supabase = getDataSupabaseAdmin();

  const from = new Date();
  from.setUTCDate(from.getUTCDate() - lookbackDays);

  const candles: Candle[] = [];

  for (let start = 0; start < MAX_ROWS; start += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("fx_candles")
      .select("symbol,timeframe,time,open,high,low,close")
      .eq("symbol", settings.symbol)
      .eq("timeframe", settings.timeframe)
      .gte("time", from.toISOString())
      .order("time", { ascending: true })
      .range(start, start + PAGE_SIZE - 1);

    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;

    candles.push(...(data as Candle[]));

    if (data.length < PAGE_SIZE) break;
  }

  return candles;
}

function filterLongOnly(
  result: MeanReversionBacktestResult
): MeanReversionBacktestResult {
  const trades = result.trades.filter((t) => t.direction === "long");

  const wins = trades.filter((t) => t.result === "win").length;
  const losses = trades.filter((t) => t.result === "loss").length;
  const expired = trades.filter((t) => t.result === "expired").length;

  const netR = trades.reduce((sum, t) => sum + t.rMultiple, 0);
  const avgR = trades.length ? netR / trades.length : null;

  let losingStreak = 0;
  let maxLosingStreak = 0;

  for (const t of trades) {
    if (t.result === "loss") {
      losingStreak++;
      maxLosingStreak = Math.max(maxLosingStreak, losingStreak);
    } else {
      losingStreak = 0;
    }
  }

  return {
    ...result,
    trades,
    tradeCount: trades.length,
    wins,
    losses,
    expired,
    winRate: trades.length ? wins / trades.length : null,
    netR,
    averageR: avgR,
    maxLosingStreak,
  };
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const key = cacheKey(url);
    const cached = cache.get(key);

    if (cached && cached.expiresAt > Date.now()) {
      return NextResponse.json({
        ok: true,
        ...cached.payload,
        cacheHit: true,
      });
    }

    const lookbackDays = numberParam(url, "lookbackDays", 90);
    const testOneTrigger = numberParam(url, "testOneTrigger", 1);
    const testTwoTrigger = numberParam(url, "testTwoTrigger", 2);
    const longOnly = booleanParam(url, "longOnly", false); // ✅ NEW

    const baseSettings: MeanReversionSettings = {
      symbol: stringParam(url, "symbol", "XAUUSD").toUpperCase(),
      timeframe: stringParam(url, "timeframe", "M5").toUpperCase(),
      timezone: stringParam(url, "timezone", "Europe/London"),
      brokerTimezone: stringParam(url, "brokerTimezone", "Europe/Athens"),
      rangeStart: stringParam(url, "rangeStart", "02:00"),
      rangeEnd: stringParam(url, "rangeEnd", "04:30"),
      finishTime: stringParam(url, "finishTime", "17:00"),
      triggerMultiple: testOneTrigger,
      targetMultiple: numberParam(url, "targetMultiple", 0.5),
      stopMultiple: numberParam(url, "stopMultiple", 0.5),
      firstBreakoutOnly: booleanParam(url, "firstBreakoutOnly", false),
    };

    const candles = await fetchCandles(baseSettings, lookbackDays);

    let oneX = runMeanReversionBacktest(candles, {
      ...baseSettings,
      triggerMultiple: testOneTrigger,
    });

    let twoX = runMeanReversionBacktest(candles, {
      ...baseSettings,
      triggerMultiple: testTwoTrigger,
    });

    // ✅ APPLY FILTER
    if (longOnly) {
      oneX = filterLongOnly(oneX);
      twoX = filterLongOnly(twoX);
    }

    const payload: BacktestPayload = {
      cacheHit: false,
      candleCount: candles.length,
      results: {
        oneX,
        twoX,
      },
      result: oneX,
    };

    cache.set(key, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      payload,
    });

    return NextResponse.json({
      ok: true,
      ...payload,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}