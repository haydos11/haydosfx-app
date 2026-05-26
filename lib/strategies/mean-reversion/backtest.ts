export type Candle = {
  symbol: string;
  timeframe: string;
  time: string;
  open: number | string;
  high: number | string;
  low: number | string;
  close: number | string;
};

export type MeanReversionSettings = {
  symbol: string;
  timeframe: string;
  timezone: string;
  brokerTimezone: string;
  rangeStart: string;
  rangeEnd: string;
  finishTime: string;
  triggerMultiple: number;
  targetMultiple: number;
  stopMultiple: number;
  firstBreakoutOnly: boolean;
};

export type MeanReversionTrade = {
  date: string;
  symbol: string;
  direction: "long" | "short";
  boxHigh: number;
  boxLow: number;
  range: number;
  rangeStartTime: string;
  rangeEndTime: string;
  finishTime: string;
  upperTrigger: number;
  lowerTrigger: number;
  entryPrice: number;
  targetPrice: number;
  stopPrice: number;
  entryTime: string;
  exitTime: string | null;
  result: "win" | "loss" | "expired";
  rMultiple: number;
};

export type MeanReversionBacktestResult = {
  settings: MeanReversionSettings;
  availableFrom: string | null;
  availableTo: string | null;
  candleCount: number;
  tradeCount: number;
  wins: number;
  losses: number;
  expired: number;
  winRate: number | null;
  netR: number;
  averageR: number | null;
  maxLosingStreak: number;
  trades: MeanReversionTrade[];
  equityCurve: { trade: number; date: string; equityR: number }[];
};

type NormalizedCandle = {
  symbol: string;
  timeframe: string;
  time: string;
  adjustedTime: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

function n(value: number | string): number {
  return typeof value === "number" ? value : Number(value);
}

function round(value: number, digits = 2): number {
  return Number(value.toFixed(digits));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function getTimeZoneParts(date: Date, timezone: string) {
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

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";

  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

function getLocalDateKey(date: Date, timezone: string): string {
  const p = getTimeZoneParts(date, timezone);
  return `${p.year}-${p.month}-${p.day}`;
}

function getTimezoneOffsetMs(date: Date, timezone: string): number {
  const p = getTimeZoneParts(date, timezone);

  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second)
  );

  return asUtc - date.getTime();
}

function zonedLocalTimeToUtc(
  dateKey: string,
  hhmm: string,
  timezone: string
): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hour, minute] = hhmm.split(":").map(Number);

  const firstGuessUtc = new Date(
    Date.UTC(year, month - 1, day, hour, minute, 0)
  );

  const offsetMs = getTimezoneOffsetMs(firstGuessUtc, timezone);
  const utc = new Date(firstGuessUtc.getTime() - offsetMs);
  const secondOffsetMs = getTimezoneOffsetMs(utc, timezone);

  if (secondOffsetMs !== offsetMs) {
    return new Date(firstGuessUtc.getTime() - secondOffsetMs);
  }

  return utc;
}

function getStoredWallClockParts(time: string) {
  const date = new Date(time);

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hour = String(date.getUTCHours()).padStart(2, "0");
  const minute = String(date.getUTCMinutes()).padStart(2, "0");

  return {
    dateKey: `${year}-${month}-${day}`,
    hhmm: `${hour}:${minute}`,
  };
}

function storedBrokerTimeToUtc(time: string, brokerTimezone: string): Date {
  const parts = getStoredWallClockParts(time);
  return zonedLocalTimeToUtc(parts.dateKey, parts.hhmm, brokerTimezone);
}

function maxLosingStreak(trades: MeanReversionTrade[]): number {
  let current = 0;
  let max = 0;

  for (const trade of trades) {
    if (trade.result === "loss") {
      current += 1;
      max = Math.max(max, current);
    } else if (trade.result === "win") {
      current = 0;
    }
  }

  return max;
}

export function runMeanReversionBacktest(
  rawCandles: Candle[],
  settings: MeanReversionSettings
): MeanReversionBacktestResult {
  const candles: NormalizedCandle[] = rawCandles
    .map((c) => {
      const adjusted = storedBrokerTimeToUtc(c.time, settings.brokerTimezone);

      return {
        symbol: c.symbol,
        timeframe: c.timeframe,
        time: c.time,
        adjustedTime: adjusted.toISOString(),
        open: n(c.open),
        high: n(c.high),
        low: n(c.low),
        close: n(c.close),
      };
    })
    .filter(
      (c) =>
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close)
    )
    .sort(
      (a, b) =>
        new Date(a.adjustedTime).getTime() -
        new Date(b.adjustedTime).getTime()
    );

  const byLocalDate = new Map<string, NormalizedCandle[]>();

  for (const candle of candles) {
    const dateKey = getLocalDateKey(
      new Date(candle.adjustedTime),
      settings.timezone
    );

    const existing = byLocalDate.get(dateKey) ?? [];
    existing.push(candle);
    byLocalDate.set(dateKey, existing);
  }

  const trades: MeanReversionTrade[] = [];

  for (const [dateKey, dayCandles] of byLocalDate.entries()) {
    const rangeStartUtc = zonedLocalTimeToUtc(
      dateKey,
      settings.rangeStart,
      settings.timezone
    ).getTime();

    const rangeEndUtc = zonedLocalTimeToUtc(
      dateKey,
      settings.rangeEnd,
      settings.timezone
    ).getTime();

    const finishUtc = zonedLocalTimeToUtc(
      dateKey,
      settings.finishTime,
      settings.timezone
    ).getTime();

    if (rangeEndUtc <= rangeStartUtc || finishUtc <= rangeEndUtc) continue;

    const rangeCandles = dayCandles.filter((c) => {
      const t = new Date(c.adjustedTime).getTime();
      return t >= rangeStartUtc && t < rangeEndUtc;
    });

    const tradeCandles = dayCandles.filter((c) => {
      const t = new Date(c.adjustedTime).getTime();
      return t >= rangeEndUtc && t <= finishUtc;
    });

    if (rangeCandles.length < 5 || tradeCandles.length === 0) continue;

    const boxHigh = Math.max(...rangeCandles.map((c) => c.high));
    const boxLow = Math.min(...rangeCandles.map((c) => c.low));
    const range = boxHigh - boxLow;

    if (!Number.isFinite(range) || range <= 0) continue;

    const upperTrigger = boxHigh + range * settings.triggerMultiple;
    const lowerTrigger = boxLow - range * settings.triggerMultiple;

    let tradesToday = 0;
    let longTaken = false;
    let shortTaken = false;

    for (let i = 0; i < tradeCandles.length; i++) {
      const candle = tradeCandles[i];

      const hitUpper = candle.high >= upperTrigger;
      const hitLower = candle.low <= lowerTrigger;

      if (hitUpper && hitLower) continue;

      let direction: "long" | "short" | null = null;

      if (hitUpper && !shortTaken) direction = "short";
      if (hitLower && !longTaken) direction = "long";

      if (!direction) continue;
      if (settings.firstBreakoutOnly && tradesToday > 0) break;

      const entryPrice = direction === "short" ? upperTrigger : lowerTrigger;

      const targetPrice =
        direction === "short"
          ? entryPrice - range * settings.targetMultiple
          : entryPrice + range * settings.targetMultiple;

      const stopPrice =
        direction === "short"
          ? entryPrice + range * settings.stopMultiple
          : entryPrice - range * settings.stopMultiple;

      let result: MeanReversionTrade["result"] = "expired";
      let exitTime: string | null = null;
      let rMultiple = 0;

      for (let j = i; j < tradeCandles.length; j++) {
        const exitCandle = tradeCandles[j];
        const isEntryCandle = j === i;

        const rawHitTarget =
          direction === "short"
            ? exitCandle.low <= targetPrice
            : exitCandle.high >= targetPrice;

        const hitTarget = isEntryCandle ? false : rawHitTarget;

        const hitStop =
          direction === "short"
            ? exitCandle.high >= stopPrice
            : exitCandle.low <= stopPrice;

        if (hitTarget && hitStop) {
          result = "loss";
          exitTime = exitCandle.adjustedTime;
          rMultiple = -1;
          break;
        }

        if (hitStop) {
          result = "loss";
          exitTime = exitCandle.adjustedTime;
          rMultiple = -1;
          break;
        }

        if (hitTarget) {
          result = "win";
          exitTime = exitCandle.adjustedTime;

          const riskDistance = range * settings.stopMultiple;
          const rewardDistance = range * settings.targetMultiple;

          rMultiple = riskDistance > 0 ? rewardDistance / riskDistance : 0;
          break;
        }
      }

      if (result === "expired") {
        const last = tradeCandles[tradeCandles.length - 1];
        exitTime = last?.adjustedTime ?? null;

        const close = last?.close ?? entryPrice;
        const pnl =
          direction === "short" ? entryPrice - close : close - entryPrice;

        const riskDistance = range * settings.stopMultiple;
        rMultiple = riskDistance > 0 ? clamp(pnl / riskDistance, -1, 1) : 0;
      }

      trades.push({
        date: dateKey,
        symbol: settings.symbol,
        direction,
        boxHigh: round(boxHigh, 5),
        boxLow: round(boxLow, 5),
        range: round(range, 5),
        rangeStartTime: new Date(rangeStartUtc).toISOString(),
        rangeEndTime: new Date(rangeEndUtc).toISOString(),
        finishTime: new Date(finishUtc).toISOString(),
        upperTrigger: round(upperTrigger, 5),
        lowerTrigger: round(lowerTrigger, 5),
        entryPrice: round(entryPrice, 5),
        targetPrice: round(targetPrice, 5),
        stopPrice: round(stopPrice, 5),
        entryTime: candle.adjustedTime,
        exitTime,
        result,
        rMultiple: round(rMultiple, 2),
      });

      tradesToday += 1;

      if (direction === "long") longTaken = true;
      if (direction === "short") shortTaken = true;

      if (settings.firstBreakoutOnly || tradesToday >= 2) break;
    }
  }

  let equityR = 0;

  const equityCurve = trades.map((trade, index) => {
    equityR += trade.rMultiple;

    return {
      trade: index + 1,
      date: trade.date,
      equityR: round(equityR, 2),
    };
  });

  const wins = trades.filter((t) => t.result === "win").length;
  const losses = trades.filter((t) => t.result === "loss").length;
  const expired = trades.filter((t) => t.result === "expired").length;
  const netR = trades.reduce((sum, t) => sum + t.rMultiple, 0);

  return {
    settings,
    availableFrom: candles[0]?.adjustedTime ?? null,
    availableTo: candles[candles.length - 1]?.adjustedTime ?? null,
    candleCount: candles.length,
    tradeCount: trades.length,
    wins,
    losses,
    expired,
    winRate: trades.length > 0 ? wins / trades.length : null,
    netR: round(netR, 2),
    averageR: trades.length > 0 ? round(netR / trades.length, 2) : null,
    maxLosingStreak: maxLosingStreak(trades),
    trades,
    equityCurve,
  };
}