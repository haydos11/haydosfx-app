"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  CandlestickChart,
  Database,
  Loader2,
  Play,
  Settings2,
  Target,
} from "lucide-react";

type Trade = {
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

type BacktestResult = {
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
  trades: Trade[];
  equityCurve: { trade: number; date: string; equityR: number }[];
};

type ApiResponse = {
  ok: boolean;
  result: BacktestResult;
  results?: {
    oneX: BacktestResult;
    twoX: BacktestResult;
  };
  error?: string;
};

type ChartCandle = {
  symbol: string;
  timeframe: string;
  time: string;
  adjustedTime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  ts: number;
};

type ChartCandlesResponse = {
  ok: boolean;
  candles: ChartCandle[];
  error?: string;
};

const SYMBOL_OPTIONS = [
  "XAUUSD",
  "NAS100",
  "US30",
  "EURUSD",
  "GBPUSD",
  "AUDUSD",
  "USDJPY",
];

const BROKER_TIMEZONE_OPTIONS = [
  { value: "Europe/Athens", label: "Europe/Athens UTC+2/+3" },
  { value: "Etc/GMT-2", label: "Fixed UTC+2" },
  { value: "Etc/GMT-3", label: "Fixed UTC+3" },
  { value: "UTC", label: "UTC" },
];

function formatDateTime(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/London",
  }).format(new Date(value));
}

function formatTime(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  }).format(new Date(value));
}

function formatNumber(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toFixed(digits);
}

function resultClass(result: Trade["result"]) {
  if (result === "win") {
    return "border-emerald-400/30 bg-emerald-400/10 text-emerald-200";
  }

  if (result === "loss") {
    return "border-red-400/30 bg-red-400/10 text-red-200";
  }

  return "border-yellow-400/30 bg-yellow-400/10 text-yellow-200";
}

function scoreTone(value: number | null | undefined) {
  if (value === null || value === undefined) return "text-white";
  if (value > 0) return "text-emerald-200";
  if (value < 0) return "text-red-200";
  return "text-white";
}

function StatPill({
  title,
  result,
  active,
  onClick,
}: {
  title: string;
  result: BacktestResult | null;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "relative overflow-hidden rounded-3xl border p-5 text-left transition",
        active
          ? "border-amber-300/40 bg-gradient-to-br from-amber-300/15 via-white/[0.04] to-black/20 shadow-xl shadow-amber-950/20"
          : "border-white/10 bg-gradient-to-br from-white/[0.045] to-black/20 hover:border-white/20 hover:bg-white/[0.06]",
      ].join(" ")}
    >
      <div className="pointer-events-none absolute -right-12 -top-12 h-32 w-32 rounded-full bg-white/[0.035] blur-2xl" />

      <div className="relative flex items-center justify-between gap-3">
        <p className="text-xs uppercase tracking-[0.16em] text-neutral-400">
          {title}
        </p>
        <span className="rounded-full border border-white/10 bg-black/35 px-2 py-1 text-xs text-neutral-300">
          {result?.tradeCount ?? 0} trades
        </span>
      </div>

      <div className="relative mt-5 grid grid-cols-2 gap-4">
        <div>
          <p className="text-xs text-neutral-500">Win rate</p>
          <p className="mt-1 text-3xl font-semibold text-white">
            {result?.winRate === null || result?.winRate === undefined
              ? "—"
              : `${(result.winRate * 100).toFixed(1)}%`}
          </p>
        </div>

        <div>
          <p className="text-xs text-neutral-500">Net R</p>
          <p
            className={`mt-1 text-3xl font-semibold ${scoreTone(
              result?.netR
            )}`}
          >
            {formatNumber(result?.netR, 2)}
          </p>
        </div>
      </div>

      <p className="relative mt-4 text-xs text-neutral-400">
        Avg R {formatNumber(result?.averageR, 2)} · Max losing streak{" "}
        {result?.maxLosingStreak ?? "—"} · Expired {result?.expired ?? 0}
      </p>
    </button>
  );
}

function MiniTradeChart({
  candles,
  trade,
  loading,
}: {
  candles: ChartCandle[];
  trade: Trade | null;
  loading: boolean;
}) {
  if (!trade) {
    return (
      <div className="flex min-h-[440px] items-center justify-center rounded-3xl border border-dashed border-white/10 bg-black/20">
        <div className="text-center">
          <CandlestickChart className="mx-auto text-neutral-500" size={34} />
          <p className="mt-3 text-sm font-medium text-white">
            Select a trade to visualise
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Click a row in the trade log to render the breakout box.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-[440px] items-center justify-center rounded-3xl border border-white/10 bg-black/20">
        <div className="inline-flex items-center gap-2 text-sm text-neutral-400">
          <Loader2 size={16} className="animate-spin" />
          Loading chart candles…
        </div>
      </div>
    );
  }

  if (candles.length === 0) {
    return (
      <div className="flex min-h-[440px] items-center justify-center rounded-3xl border border-dashed border-white/10 bg-black/20 text-sm text-neutral-500">
        No candle data available for selected trade.
      </div>
    );
  }

  const width = 980;
  const height = 460;
  const padL = 52;
  const padR = 54;
  const padT = 28;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const levels = [
    trade.boxHigh,
    trade.boxLow,
    trade.upperTrigger,
    trade.lowerTrigger,
    trade.entryPrice,
    trade.targetPrice,
    trade.stopPrice,
    ...candles.flatMap((c) => [c.high, c.low]),
  ];

  const minPrice = Math.min(...levels);
  const maxPrice = Math.max(...levels);
  const buffer = Math.max((maxPrice - minPrice) * 0.14, 0.0001);
  const lo = minPrice - buffer;
  const hi = maxPrice + buffer;

  const minTs = candles[0].ts;
  const maxTs = candles[candles.length - 1].ts;
  const tsRange = Math.max(maxTs - minTs, 1);

  const x = (ts: number) => padL + ((ts - minTs) / tsRange) * plotW;
  const y = (price: number) => padT + ((hi - price) / (hi - lo)) * plotH;
  const line = (price: number) => y(price);

  const candleW = Math.max(2, Math.min(7, plotW / candles.length - 1));

  const rangeStartX = x(new Date(trade.rangeStartTime).getTime());
  const rangeEndX = x(new Date(trade.rangeEndTime).getTime());
  const finishX = x(new Date(trade.finishTime).getTime());
  const entryX = x(new Date(trade.entryTime).getTime());
  const exitX = trade.exitTime
    ? x(new Date(trade.exitTime).getTime())
    : finishX;

  const priceLines = [
    {
      label: "Box High",
      price: trade.boxHigh,
      stroke: "rgba(245,158,11,0.85)",
      dash: "4 4",
    },
    {
      label: "Box Low",
      price: trade.boxLow,
      stroke: "rgba(245,158,11,0.85)",
      dash: "4 4",
    },
    {
      label: "Entry",
      price: trade.entryPrice,
      stroke: "rgba(255,255,255,0.82)",
      dash: "0",
    },
    {
      label: "Target",
      price: trade.targetPrice,
      stroke: "rgba(16,185,129,0.92)",
      dash: "6 5",
    },
    {
      label: "Stop",
      price: trade.stopPrice,
      stroke: "rgba(248,113,113,0.92)",
      dash: "6 5",
    },
  ];

  return (
    <div className="rounded-3xl border border-white/10 bg-gradient-to-br from-black/50 to-white/[0.025] p-4">
      <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <h3 className="font-semibold text-white">
            {trade.symbol} · {trade.date} · {trade.direction.toUpperCase()}
          </h3>
          <p className="mt-1 text-xs text-neutral-500">
            Box {formatTime(trade.rangeStartTime)}–
            {formatTime(trade.rangeEndTime)} · Entry{" "}
            {formatTime(trade.entryTime)} · Exit {formatTime(trade.exitTime)} ·{" "}
            <span className={scoreTone(trade.rMultiple)}>
              {formatNumber(trade.rMultiple, 2)}R
            </span>
          </p>
        </div>

        <span
          className={`w-fit rounded-full border px-3 py-1 text-xs ${resultClass(
            trade.result
          )}`}
        >
          {trade.result.toUpperCase()}
        </span>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-white/10 bg-black/30">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-[460px] min-w-[940px] w-full"
          role="img"
        >
          <defs>
            <linearGradient id="boxFill" x1="0" x2="1">
              <stop offset="0%" stopColor="rgba(245,158,11,0.20)" />
              <stop offset="100%" stopColor="rgba(245,158,11,0.06)" />
            </linearGradient>
            <linearGradient id="tradeFill" x1="0" x2="1">
              <stop offset="0%" stopColor="rgba(255,255,255,0.045)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0.015)" />
            </linearGradient>
          </defs>

          <rect x={0} y={0} width={width} height={height} fill="transparent" />

          {[0.25, 0.5, 0.75].map((p) => (
            <line
              key={p}
              x1={padL}
              x2={width - padR}
              y1={padT + plotH * p}
              y2={padT + plotH * p}
              stroke="rgba(255,255,255,0.06)"
              strokeDasharray="3 6"
            />
          ))}

          <rect
            x={rangeStartX}
            y={line(trade.boxHigh)}
            width={Math.max(rangeEndX - rangeStartX, 1)}
            height={Math.max(line(trade.boxLow) - line(trade.boxHigh), 1)}
            fill="url(#boxFill)"
            stroke="rgba(245,158,11,0.65)"
            strokeWidth="1.2"
            rx="6"
          />

          <rect
            x={rangeEndX}
            y={line(trade.boxHigh)}
            width={Math.max(finishX - rangeEndX, 1)}
            height={Math.max(line(trade.boxLow) - line(trade.boxHigh), 1)}
            fill="url(#tradeFill)"
            stroke="rgba(255,255,255,0.13)"
            strokeDasharray="5 5"
            rx="6"
          />

          {priceLines.map((l) => (
            <g key={l.label}>
              <line
                x1={padL}
                x2={width - padR}
                y1={line(l.price)}
                y2={line(l.price)}
                stroke={l.stroke}
                strokeDasharray={l.dash}
              />
              <text
                x={width - padR + 8}
                y={line(l.price) + 3}
                fontSize="10"
                fill="rgba(255,255,255,0.68)"
              >
                {l.label}
              </text>
            </g>
          ))}

          <line
            x1={rangeStartX}
            x2={rangeStartX}
            y1={padT}
            y2={height - padB}
            stroke="rgba(245,158,11,0.35)"
            strokeDasharray="4 7"
          />

          <line
            x1={rangeEndX}
            x2={rangeEndX}
            y1={padT}
            y2={height - padB}
            stroke="rgba(245,158,11,0.45)"
            strokeDasharray="4 7"
          />

          <line
            x1={entryX}
            x2={entryX}
            y1={padT}
            y2={height - padB}
            stroke="rgba(255,255,255,0.35)"
            strokeDasharray="4 4"
          />

          <line
            x1={exitX}
            x2={exitX}
            y1={padT}
            y2={height - padB}
            stroke="rgba(255,255,255,0.2)"
            strokeDasharray="4 4"
          />

          {candles.map((c, idx) => {
            const cx = x(c.ts);
            const up = c.close >= c.open;
            const bodyY = y(Math.max(c.open, c.close));
            const bodyH = Math.max(Math.abs(y(c.open) - y(c.close)), 1.2);

            return (
              <g key={`${c.time}-${idx}`}>
                <line
                  x1={cx}
                  x2={cx}
                  y1={y(c.high)}
                  y2={y(c.low)}
                  stroke={
                    up
                      ? "rgba(45,212,191,0.82)"
                      : "rgba(248,113,113,0.82)"
                  }
                  strokeWidth="1"
                />
                <rect
                  x={cx - candleW / 2}
                  y={bodyY}
                  width={candleW}
                  height={bodyH}
                  rx="1.5"
                  fill={
                    up
                      ? "rgba(45,212,191,0.85)"
                      : "rgba(248,113,113,0.85)"
                  }
                />
              </g>
            );
          })}

          <circle cx={entryX} cy={line(trade.entryPrice)} r="5.5" fill="white" />

          <circle
            cx={exitX}
            cy={line(
              trade.result === "win"
                ? trade.targetPrice
                : trade.result === "loss"
                  ? trade.stopPrice
                  : trade.entryPrice
            )}
            r="5.5"
            fill={
              trade.result === "win"
                ? "rgb(16,185,129)"
                : trade.result === "loss"
                  ? "rgb(248,113,113)"
                  : "rgb(250,204,21)"
            }
          />

          <text
            x={padL}
            y={height - 14}
            fontSize="10"
            fill="rgba(255,255,255,0.45)"
          >
            {formatTime(candles[0].adjustedTime)}
          </text>

          <text
            x={width - padR}
            y={height - 14}
            textAnchor="end"
            fontSize="10"
            fill="rgba(255,255,255,0.45)"
          >
            {formatTime(candles[candles.length - 1].adjustedTime)}
          </text>
        </svg>
      </div>
    </div>
  );
}

export default function MeanReversionClient() {
  const [symbol, setSymbol] = useState("XAUUSD");
  const [lookbackDays, setLookbackDays] = useState(90);
  const [brokerTimezone, setBrokerTimezone] = useState("Europe/Athens");
  const [rangeStart, setRangeStart] = useState("02:00");
  const [rangeEnd, setRangeEnd] = useState("04:30");
  const [finishTime, setFinishTime] = useState("17:00");
  const [testOneTrigger, setTestOneTrigger] = useState(1);
  const [testTwoTrigger, setTestTwoTrigger] = useState(2);
  const [targetMultiple, setTargetMultiple] = useState(0.5);
  const [stopMultiple, setStopMultiple] = useState(0.5);
  const [firstBreakoutOnly, setFirstBreakoutOnly] = useState(false);

  const [activeTest, setActiveTest] = useState<"oneX" | "twoX">("oneX");
  const [loading, setLoading] = useState(false);
  const [chartLoading, setChartLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [chartCandles, setChartCandles] = useState<ChartCandle[]>([]);
  const [oneX, setOneX] = useState<BacktestResult | null>(null);
  const [twoX, setTwoX] = useState<BacktestResult | null>(null);
  const [selectedTrade, setSelectedTrade] = useState<Trade | null>(null);

  const queryString = useMemo(() => {
    const params = new URLSearchParams({
      symbol,
      timeframe: "M5",
      timezone: "Europe/London",
      brokerTimezone,
      lookbackDays: String(lookbackDays),
      rangeStart,
      rangeEnd,
      finishTime,
      testOneTrigger: String(testOneTrigger),
      testTwoTrigger: String(testTwoTrigger),
      targetMultiple: String(targetMultiple),
      stopMultiple: String(stopMultiple),
      firstBreakoutOnly: String(firstBreakoutOnly),
    });

    return params.toString();
  }, [
    symbol,
    brokerTimezone,
    lookbackDays,
    rangeStart,
    rangeEnd,
    finishTime,
    testOneTrigger,
    testTwoTrigger,
    targetMultiple,
    stopMultiple,
    firstBreakoutOnly,
  ]);

  const result = activeTest === "oneX" ? oneX : twoX;
  const activeTrigger = activeTest === "oneX" ? testOneTrigger : testTwoTrigger;

  async function loadChartCandles(trade: Trade | null) {
    if (!trade) {
      setChartCandles([]);
      return;
    }

    setChartLoading(true);

    try {
      const from = new Date(
        new Date(trade.rangeStartTime).getTime() - 45 * 60 * 1000
      ).toISOString();

      const to = new Date(
        new Date(trade.finishTime).getTime() + 45 * 60 * 1000
      ).toISOString();

      const params = new URLSearchParams({
        symbol,
        timeframe: "M5",
        brokerTimezone,
        from,
        to,
      });

      const response = await fetch(
        `/api/admin/strategy-stats/mean-reversion/chart-candles?${params.toString()}`,
        { cache: "no-store" }
      );

      const json = (await response.json()) as ChartCandlesResponse;

      if (!response.ok || !json.ok) {
        throw new Error(json.error ?? "Failed to load chart candles");
      }

      setChartCandles(json.candles ?? []);
    } catch {
      setChartCandles([]);
    } finally {
      setChartLoading(false);
    }
  }

  async function runBacktest() {
    setLoading(true);
    setError(null);
    setChartCandles([]);

    try {
      const response = await fetch(
        `/api/admin/strategy-stats/mean-reversion?${queryString}`,
        { cache: "no-store" }
      );

      const json = (await response.json()) as ApiResponse;

      if (!response.ok || !json.ok) {
        throw new Error(json.error ?? "Failed to run backtest");
      }

      const nextOneX = json.results?.oneX ?? json.result;
      const nextTwoX = json.results?.twoX ?? null;
      const nextSelectedTrade = nextOneX.trades.at(-1) ?? null;

      setOneX(nextOneX);
      setTwoX(nextTwoX);
      setActiveTest("oneX");
      setSelectedTrade(nextSelectedTrade);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
      setOneX(null);
      setTwoX(null);
      setSelectedTrade(null);
      setChartCandles([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    runBacktest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadChartCandles(selectedTrade);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTrade, symbol, brokerTimezone]);

  const recentTrades = result?.trades.slice(-30).reverse() ?? [];
  const latestEquity = result?.equityCurve.at(-1)?.equityR ?? null;

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.07] via-white/[0.025] to-black/30 p-6 shadow-2xl shadow-black/25">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/20 bg-amber-400/10 px-3 py-1 text-xs font-medium text-amber-200">
              <Target size={13} />
              Mean Reversion Lab
            </div>

            <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white">
              Breakout Range Mean Reversion
            </h2>

            <p className="mt-2 max-w-3xl text-sm leading-6 text-neutral-400">
              Test the London range, compare custom breakout distances, and
              inspect every trade with a visual candle replay.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-black/35 px-4 py-3 text-sm text-neutral-300">
            <div className="flex items-center gap-2 text-white">
              <Database size={15} />
              Data range
            </div>
            <p className="mt-1 text-xs text-neutral-400">
              {formatDateTime(result?.availableFrom ?? null)} →{" "}
              {formatDateTime(result?.availableTo ?? null)}
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.045] to-black/25 p-5">
        <div className="mb-5 flex items-center gap-2 text-white">
          <Settings2 size={17} />
          <h3 className="font-semibold">Backtest Settings</h3>
        </div>

        <div className="grid gap-4 md:grid-cols-4">
          <label className="space-y-1">
            <span className="text-xs text-neutral-500">Symbol</span>
            <select
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white"
            >
              {SYMBOL_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-xs text-neutral-500">Lookback</span>
            <select
              value={lookbackDays}
              onChange={(e) => setLookbackDays(Number(e.target.value))}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white"
            >
              <option value={14}>14 days</option>
              <option value={30}>30 days</option>
              <option value={90}>3 months</option>
              <option value={180}>6 months</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-xs text-neutral-500">Broker Timezone</span>
            <select
              value={brokerTimezone}
              onChange={(e) => setBrokerTimezone(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white"
            >
              {BROKER_TIMEZONE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-xs text-neutral-500">Range Start</span>
            <input
              type="time"
              value={rangeStart}
              onChange={(e) => setRangeStart(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white"
            />
          </label>

          <label className="space-y-1">
            <span className="text-xs text-neutral-500">Range End</span>
            <input
              type="time"
              value={rangeEnd}
              onChange={(e) => setRangeEnd(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white"
            />
          </label>

          <label className="space-y-1">
            <span className="text-xs text-neutral-500">Finish Time</span>
            <input
              type="time"
              value={finishTime}
              onChange={(e) => setFinishTime(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white"
            />
          </label>

          <label className="space-y-1">
            <span className="text-xs text-neutral-500">
              Test A Breakout Distance
            </span>
            <input
              type="number"
              step="0.25"
              value={testOneTrigger}
              onChange={(e) => setTestOneTrigger(Number(e.target.value))}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white"
            />
          </label>

          <label className="space-y-1">
            <span className="text-xs text-neutral-500">
              Test B Breakout Distance
            </span>
            <input
              type="number"
              step="0.25"
              value={testTwoTrigger}
              onChange={(e) => setTestTwoTrigger(Number(e.target.value))}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white"
            />
          </label>

          <label className="space-y-1">
            <span className="text-xs text-neutral-500">Target Distance</span>
            <input
              type="number"
              step="0.25"
              value={targetMultiple}
              onChange={(e) => setTargetMultiple(Number(e.target.value))}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white"
            />
          </label>

          <label className="space-y-1">
            <span className="text-xs text-neutral-500">Stop Distance</span>
            <input
              type="number"
              step="0.25"
              value={stopMultiple}
              onChange={(e) => setStopMultiple(Number(e.target.value))}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white"
            />
          </label>
        </div>

        <div className="mt-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <label className="inline-flex items-center gap-2 text-sm text-neutral-300">
            <input
              type="checkbox"
              checked={firstBreakoutOnly}
              onChange={(e) => setFirstBreakoutOnly(e.target.checked)}
            />
            First breakout only
          </label>

          <button
            type="button"
            onClick={runBacktest}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <Play size={15} />
            )}
            Run Backtest
          </button>
        </div>

        {error ? (
          <div className="mt-4 rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm text-red-200">
            {error}
          </div>
        ) : null}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <StatPill
          title={`${testOneTrigger}x Range Break`}
          result={oneX}
          active={activeTest === "oneX"}
          onClick={() => {
            setActiveTest("oneX");
            setSelectedTrade(oneX?.trades.at(-1) ?? null);
          }}
        />

        <StatPill
          title={`${testTwoTrigger}x Range Break`}
          result={twoX}
          active={activeTest === "twoX"}
          onClick={() => {
            setActiveTest("twoX");
            setSelectedTrade(twoX?.trades.at(-1) ?? null);
          }}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        {[
          [
            "Total Trades",
            String(result?.tradeCount ?? "—"),
            `${result?.candleCount ?? 0} candles tested`,
          ],
          [
            "Win Rate",
            result?.winRate === null || result?.winRate === undefined
              ? "—"
              : `${(result.winRate * 100).toFixed(1)}%`,
            `${result?.wins ?? 0} wins / ${result?.losses ?? 0} losses`,
          ],
          [
            "Net R",
            formatNumber(result?.netR, 2),
            `Avg R: ${formatNumber(result?.averageR, 2)}`,
          ],
          [
            "Max Losing Streak",
            String(result?.maxLosingStreak ?? "—"),
            `${result?.expired ?? 0} expired trades`,
          ],
        ].map(([label, value, desc]) => (
          <div
            key={label}
            className="rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.045] to-black/20 p-5"
          >
            <p className="text-xs uppercase tracking-[0.16em] text-neutral-500">
              {label}
            </p>
            <p
              className={`mt-3 text-3xl font-semibold ${
                label === "Net R" ? scoreTone(result?.netR) : "text-white"
              }`}
            >
              {value}
            </p>
            <p className="mt-2 text-xs text-neutral-400">{desc}</p>
          </div>
        ))}
      </div>

      <div className="rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.045] to-black/25 p-5">
        <div className="mb-5 flex items-center gap-2 text-white">
          <BarChart3 size={17} />
          <h3 className="font-semibold">
            Trade Visualiser · {activeTrigger}x Test
          </h3>
        </div>

        <MiniTradeChart
          candles={chartCandles}
          trade={selectedTrade}
          loading={chartLoading}
        />
      </div>

      <div className="rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.045] to-black/25 p-5">
        <div className="mb-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-white">
            <Activity size={17} />
            <h3 className="font-semibold">Recent Trade Log</h3>
          </div>

          <div className="text-xs text-neutral-500">
            Latest cumulative R:{" "}
            <span className={scoreTone(latestEquity)}>
              {formatNumber(latestEquity, 2)}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-white/10">
          <table className="w-full min-w-[1000px] text-left text-sm">
            <thead className="bg-white/[0.04] text-xs uppercase tracking-[0.14em] text-neutral-500">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Direction</th>
                <th className="px-4 py-3">Range</th>
                <th className="px-4 py-3">Entry Time</th>
                <th className="px-4 py-3">Entry</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">Stop</th>
                <th className="px-4 py-3">Result</th>
                <th className="px-4 py-3">R</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-white/10">
              {recentTrades.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-4 py-10 text-center text-sm text-neutral-500"
                  >
                    No strategy trades calculated yet.
                  </td>
                </tr>
              ) : (
                recentTrades.map((trade, index) => {
                  const selected = selectedTrade?.entryTime === trade.entryTime;

                  return (
                    <tr
                      key={`${trade.entryTime}-${index}`}
                      onClick={() => setSelectedTrade(trade)}
                      className={[
                        "cursor-pointer transition hover:bg-white/[0.05]",
                        selected ? "bg-amber-300/10" : "",
                      ].join(" ")}
                    >
                      <td className="px-4 py-3 text-neutral-300">
                        {trade.date}
                      </td>
                      <td className="px-4 py-3 text-neutral-300">
                        {trade.direction}
                      </td>
                      <td className="px-4 py-3 text-neutral-300">
                        {formatNumber(trade.range, 2)}
                      </td>
                      <td className="px-4 py-3 text-neutral-300">
                        {formatTime(trade.entryTime)}
                      </td>
                      <td className="px-4 py-3 text-neutral-300">
                        {formatNumber(trade.entryPrice, 2)}
                      </td>
                      <td className="px-4 py-3 text-neutral-300">
                        {formatNumber(trade.targetPrice, 2)}
                      </td>
                      <td className="px-4 py-3 text-neutral-300">
                        {formatNumber(trade.stopPrice, 2)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full border px-2 py-1 text-xs ${resultClass(
                            trade.result
                          )}`}
                        >
                          {trade.result}
                        </span>
                      </td>
                      <td
                        className={`px-4 py-3 ${scoreTone(trade.rMultiple)}`}
                      >
                        {formatNumber(trade.rMultiple, 2)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}