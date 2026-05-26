import { NextResponse } from "next/server";
import { getDataSupabaseAdmin } from "@/lib/supabase/dataAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Candle = {
  symbol: string;
  timeframe: string;
  time: string;
  open: number | string;
  high: number | string;
  low: number | string;
  close: number | string;
};

function stringParam(url: URL, key: string, fallback: string): string {
  return url.searchParams.get(key) ?? fallback;
}

function getTimezoneOffsetMs(date: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);

  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);

  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second")
  );

  return asUtc - date.getTime();
}

function zonedLocalTimeToUtcMs(
  dateKey: string,
  hhmm: string,
  timezone: string
): number {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hour, minute] = hhmm.split(":").map(Number);

  const firstGuessUtc = new Date(
    Date.UTC(year, month - 1, day, hour, minute, 0)
  );

  const offsetMs = getTimezoneOffsetMs(firstGuessUtc, timezone);
  const utc = new Date(firstGuessUtc.getTime() - offsetMs);
  const secondOffsetMs = getTimezoneOffsetMs(utc, timezone);

  if (secondOffsetMs !== offsetMs) {
    return firstGuessUtc.getTime() - secondOffsetMs;
  }

  return utc.getTime();
}

function storedBrokerTimeToUtcMs(time: string, brokerTimezone: string): number {
  const date = new Date(time);

  const dateKey = [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");

  const hhmm = [
    String(date.getUTCHours()).padStart(2, "0"),
    String(date.getUTCMinutes()).padStart(2, "0"),
  ].join(":");

  return zonedLocalTimeToUtcMs(dateKey, hhmm, brokerTimezone);
}

function utcMsToStoredBrokerIso(utcMs: number, brokerTimezone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: brokerTimezone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";

  const storedMs = Date.UTC(
    Number(get("year")),
    Number(get("month")) - 1,
    Number(get("day")),
    Number(get("hour")),
    Number(get("minute")),
    Number(get("second"))
  );

  return new Date(storedMs).toISOString();
}

function n(value: number | string): number {
  return typeof value === "number" ? value : Number(value);
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const supabase = getDataSupabaseAdmin();

    const symbol = stringParam(url, "symbol", "XAUUSD").toUpperCase();
    const timeframe = stringParam(url, "timeframe", "M5").toUpperCase();
    const brokerTimezone = stringParam(url, "brokerTimezone", "Europe/Athens");

    const fromRaw = url.searchParams.get("from");
    const toRaw = url.searchParams.get("to");

    if (!fromRaw || !toRaw) {
      return NextResponse.json(
        { ok: false, error: "Missing from/to params" },
        { status: 400 }
      );
    }

    const fromMs = new Date(fromRaw).getTime();
    const toMs = new Date(toRaw).getTime();

    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
      return NextResponse.json(
        { ok: false, error: "Invalid from/to params" },
        { status: 400 }
      );
    }

    const storedFrom = utcMsToStoredBrokerIso(fromMs, brokerTimezone);
    const storedTo = utcMsToStoredBrokerIso(toMs, brokerTimezone);

    const { data, error } = await supabase
      .from("fx_candles")
      .select("symbol,timeframe,time,open,high,low,close")
      .eq("symbol", symbol)
      .eq("timeframe", timeframe)
      .gte("time", storedFrom)
      .lte("time", storedTo)
      .order("time", { ascending: true })
      .limit(500);

    if (error) {
      throw new Error(error.message);
    }

    const candles = ((data ?? []) as Candle[]).map((c) => {
      const adjustedTs = storedBrokerTimeToUtcMs(c.time, brokerTimezone);

      return {
        symbol: c.symbol,
        timeframe: c.timeframe,
        time: c.time,
        adjustedTime: new Date(adjustedTs).toISOString(),
        ts: adjustedTs,
        open: n(c.open),
        high: n(c.high),
        low: n(c.low),
        close: n(c.close),
      };
    });

    return NextResponse.json({
      ok: true,
      candles,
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