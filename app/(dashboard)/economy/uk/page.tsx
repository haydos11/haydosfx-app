"use client";

import { useEffect, useMemo, useState } from "react";
import { SeriesSource } from "@/components/economy/SeriesSource";
import { SurveySources } from "@/components/economy/SurveySources";
import { EconCard } from "@/components/economy/EconCard";

type Point = { date: string; value: number };

type CardSeries = {
  provider?:string;
  frequency?:string;
  refreshedAt?:string;
  slug?: string;
  preferred?: boolean;
  id: string;
  label: string;
  units: "level" | "pct";
  decimals: number;
  latest: number | null;
  latestDate: string | null;
  points: Point[];
};

type Range = "ytd" | "1y" | "2y" | "3y" | "5y" | "10y" | "max";

const DEFAULT_RANGE: Range = "3y";
const RANGES: Range[] = ["ytd", "1y", "2y", "3y", "5y", "10y", "max"];

const toISO = (d: Date) => d.toISOString().slice(0, 10);

function shiftMonths(base: Date, months: number): Date {
  const d = new Date(base);
  d.setMonth(d.getMonth() + months);
  return d;
}

function shiftYears(base: Date, years: number): Date {
  const d = new Date(base);
  d.setFullYear(d.getFullYear() + years);
  return d;
}

/**
 * This is the ACTUAL visible range the user selected.
 */
function displayStartFor(r: Range): string {
  const now = new Date();

  if (r === "max") return "1990-01-01";

  if (r === "ytd") {
    return toISO(new Date(now.getFullYear(), 0, 1));
  }

  const years: Record<Exclude<Range, "ytd" | "max">, number> = {
    "1y": 1,
    "2y": 2,
    "3y": 3,
    "5y": 5,
    "10y": 10,
  };

  return toISO(shiftYears(now, -years[r]));
}

/**
 * This is the fetch range. We fetch some extra history so
 * trend calculations like 3m vs 6m still have enough lookback.
 */
function fetchStartFor(r: Range): string {
  if (r === "max") return "1990-01-01";

  const displayStart = new Date(`${displayStartFor(r)}T00:00:00`);
  return toISO(shiftMonths(displayStart, -14));
}

function trimPointsToRange(points: Point[], startIso: string): Point[] {
  return points.filter((p) => p.date >= startIso);
}

function withTrimmedLatest(series: CardSeries, visibleStart: string): CardSeries | null {
  const trimmedPoints = trimPointsToRange(series.points ?? [], visibleStart);
  if (!trimmedPoints.length) return null;

  const latest = trimmedPoints[trimmedPoints.length - 1];

  return {
    ...series,
    latest: latest.value,
    latestDate: latest.date,
    points: trimmedPoints,
  };
}

export default function UkEconomyPage() {
  const [view,setView] = useState("core");
  const [entries, setEntries] = useState<CardSeries[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [range, setRange] = useState<Range>(DEFAULT_RANGE);
  const [showTrend, setShowTrend] = useState(false);

  const visibleStart = useMemo(() => displayStartFor(range), [range]);
  const fetchStart = useMemo(() => fetchStartFor(range), [range]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const res = await fetch(
          `/api/economy?country=gb&set=${view}&start=${fetchStart}`,
          { cache: "no-store" }
        );

        if (!res.ok) throw new Error(await res.text());

        const json: { series?: CardSeries[]; error?: string; errors?: {error:string}[] } = await res.json();

        const rawSeries: CardSeries[] = json.series ?? [];

        const trimmed = rawSeries
          .map((s) => withTrimmedLatest(s, visibleStart))
          .filter((s): s is CardSeries => Boolean(s))
          .filter((s) => (s.points?.length ?? 0) > 0);

        if (!cancelled) {
          setEntries(trimmed);
          setErr(json.errors?.map(item=>item.error).join(" · ")||null);
        }
      } catch (e: unknown) {
        if (!cancelled) {
          setErr(e instanceof Error ? e.message : String(e));
          setEntries([]);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [fetchStart, visibleStart, view]);

  // Do not present delayed survey data as current activity.
  const delayed=entries.filter(s=>(s.id.includes("-oecd-")||s.id.endsWith("-confidence"))&&
    s.latestDate&&Date.now()-Date.parse(s.latestDate)>95*86400000);
  const current=entries.filter(s=>!delayed.includes(s));

  return (
    <div className="w-full space-y-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">UK Economy Snapshot</h1>
          <p className="mt-1 text-sm text-slate-400">
            Release dates show when the news came out. Charts track the period measured.
            First seen means the day the app detected a new reading.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowTrend((s) => !s)}
            className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs text-slate-200 hover:bg-white/10"
          >
            {showTrend ? "Hide ROC 3m vs 6m" : "Show ROC 3m vs 6m"}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[["core","Overview"],["prices","Inflation"]].map(([key,label])=>(
          <button key={key} type="button" aria-pressed={view===key}
            onClick={()=>{if(view!==key){setEntries([]);setView(key)}}}
            className={"rounded-md px-3 py-1.5 text-sm font-medium "+(view===key?"bg-violet-600 text-white":"bg-white/5 text-slate-300")}>
            {label}
          </button>
        ))}
        <span className="mx-1 border-l border-white/15" />
        {RANGES.map((r) => (
          <button
            key={r}
            onClick={() => setRange(r)}
            className={`rounded-full px-3 py-1.5 text-sm ${
              range === r
                ? "bg-violet-600 text-white"
                : "bg-white/5 text-slate-300 hover:bg-white/10"
            }`}
            aria-pressed={range === r}
          >
            {r.toUpperCase()}
          </button>
        ))}
      </div>

      {err && <div className="text-red-400">{err}</div>}

      {view==="core"&&<SurveySources country="uk" />}
      <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-4">
        {current.map((s) => (
          <div className="min-w-0 space-y-1" key={s.id+range}>
            <EconCard
            title={s.label}
            latest={s.latest}
            releaseInfo={<SeriesSource series={s} />}
            units={s.units}
            decimals={s.decimals}
            points={s.points}
            showTrend={showTrend}
          />
          </div>
        ))}
      </div>
      {delayed.length>0&&<details className="rounded-xl border border-amber-300/20 px-4 py-3">
        <summary className="cursor-pointer text-sm text-amber-200">Delayed surveys · {delayed.map(s=>s.label+" ("+s.latestDate?.slice(0,7)+")").join(", ")}</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {delayed.map(s=><EconCard key={s.id+range} title={s.label+" · historical"} latest={s.latest}
            releaseInfo={<SeriesSource series={s}/>} units={s.units} decimals={s.decimals} points={s.points}/>)}
        </div>
      </details>}
    </div>
  );
}
