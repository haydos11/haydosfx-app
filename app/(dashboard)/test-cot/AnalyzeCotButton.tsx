"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Sparkles, X, RefreshCw, Copy, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
  DialogClose,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import clsx from "clsx";

import { type CotAnalysisInput, buildLeanPrompt, fmtNum, fmtPct, fmtUsd, fmtScore } from "@/lib/cot/weekly-input";
export type { CotAnalysisInput } from "@/lib/cot/weekly-input";

type AnalyzeRequest = {
  click: true;
  force: boolean;
  noStyle: true;
  asset: string;
  code: string;
  latestDate?: string | null;
  inputSnapshot: CotAnalysisInput;
  testPrompt?: string;
};

type AnalyzeResponse = {
  ok: boolean;
  text?: string;
  cached?: boolean;
  error?: string;
};

function RenderBrief({ text }: { text: string }) {
  const blocks = React.useMemo(() => {
    const lines = (text ?? "").replace(/\r\n/g, "\n").split("\n");

    type Block =
      | { kind: "h3"; text: string }
      | { kind: "ul"; items: string[] }
      | { kind: "p"; text: string };

    const out: Block[] = [];
    let pBuf: string[] = [];
    let ulBuf: string[] = [];

    const flushP = () => {
      const t = pBuf.join(" ").trim();
      if (t) out.push({ kind: "p", text: t });
      pBuf = [];
    };

    const flushUL = () => {
      if (ulBuf.length) out.push({ kind: "ul", items: ulBuf });
      ulBuf = [];
    };

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        flushUL();
        flushP();
        continue;
      }

      const h3 = line.match(/^###\s+(.*)$/);
      if (h3) {
        flushUL();
        flushP();
        out.push({ kind: "h3", text: h3[1].trim() });
        continue;
      }

      const bullet = line.match(/^[-•]\s+(.*)$/);
      if (bullet) {
        flushP();
        ulBuf.push(bullet[1].trim());
        continue;
      }

      flushUL();
      pBuf.push(line);
    }

    flushUL();
    flushP();
    return out;
  }, [text]);

  return (
    <div className="space-y-4">
      {blocks.map((b, i) => {
        if (b.kind === "h3") {
          return (
            <div key={i} className="pt-1">
              <div className="text-[11px] uppercase tracking-wide text-neutral-500">
                Section
              </div>
              <div className="text-base font-semibold text-neutral-100">
                {b.text}
              </div>
            </div>
          );
        }

        if (b.kind === "ul") {
          return (
            <ul
              key={i}
              className="list-disc space-y-1 pl-5 text-sm leading-6 text-neutral-200"
            >
              {b.items.map((it, j) => (
                <li key={j} className="marker:text-neutral-600">
                  {it}
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={i} className="text-sm leading-6 text-neutral-200">
            {b.text}
          </p>
        );
      })}
    </div>
  );
}

function MetricCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-neutral-800/70 bg-neutral-900/35 px-3 py-2">
      <div className="text-[11px] text-neutral-500">{label}</div>
      <div className="mt-0.5 text-sm font-semibold tabular-nums text-neutral-100">
        {value}
      </div>
    </div>
  );
}

function SkeletonLine({ short }: { short?: boolean }) {
  return (
    <div
      className={clsx(
        "h-3 rounded-full bg-neutral-800/70 animate-pulse",
        short ? "w-2/3" : "w-full"
      )}
    />
  );
}

function ThinkingDots() {
  return (
    <span className="inline-flex items-center gap-1">
      <span className="h-1.5 w-1.5 rounded-full bg-neutral-500 animate-bounce [animation-delay:-200ms]" />
      <span className="h-1.5 w-1.5 rounded-full bg-neutral-500 animate-bounce [animation-delay:-100ms]" />
      <span className="h-1.5 w-1.5 rounded-full bg-neutral-500 animate-bounce" />
    </span>
  );
}

export default function AnalyzeCotButton({
  input,
  force = false,
  compact = false,
}: {
  input: CotAnalysisInput;
  force?: boolean;
  compact?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [text, setText] = React.useState<string>("");
  const [cached, setCached] = React.useState<boolean | null>(null);

  async function run(forceRefresh = force): Promise<void> {
    try {
      setBusy(true);
      setError(null);

      const testPrompt = buildLeanPrompt(input);

      const body: AnalyzeRequest = {
        click: true,
        force: forceRefresh,
        noStyle: true,
        asset: input.asset,
        code: input.code,
        latestDate: input.latestDate ?? null,
        inputSnapshot: input,
        testPrompt,
      };

      const res = await fetch("/api/news/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const json = (await res.json().catch(() => ({}))) as Partial<AnalyzeResponse>;
      if (!json?.ok) throw new Error(json?.error || "AI request failed");

      setCached(Boolean(json.cached));
      setText(String(json.text ?? "").trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI request failed");
    } finally {
      setBusy(false);
    }
  }

  function handleOpenChange(v: boolean) {
    setOpen(v);
    if (v && !text && !busy) void run();
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {compact ? (
          <button
            type="button"
            aria-label={`Analyze ${input.code}`}
            className="inline-flex h-5 w-5 items-center justify-center text-slate-600 transition-colors hover:text-slate-300"
          >
            <Sparkles className="h-3.5 w-3.5" />
          </button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="border-neutral-700 bg-neutral-900 text-slate-300 hover:bg-neutral-800 hover:text-white"
            aria-label="Analyze positioning"
          >
            <Sparkles className="mr-2 h-4 w-4" />
            Analyze
          </Button>
        )}
      </DialogTrigger>

      <DialogContent
        className={clsx(
          "fixed right-0 top-0 h-screen w-full max-w-2xl translate-x-0 rounded-none border-l border-neutral-800 border-t-0 border-r-0 border-b-0",
          "bg-neutral-950/95 p-0 text-neutral-100 shadow-2xl backdrop-blur",
          "flex flex-col overflow-hidden"
        )}
      >
        <DialogHeader className="shrink-0 border-b border-neutral-800/70 bg-neutral-950/70 px-5 py-4">
          <div className="flex items-start justify-between gap-4">
            <DialogTitle className="flex min-w-0 items-center gap-3 text-base sm:text-lg">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-fuchsia-500/10 ring-1 ring-fuchsia-500/20">
                <Sparkles className="h-4 w-4 text-fuchsia-300" />
              </span>

              <span className="min-w-0">
                <span className="block truncate font-semibold">
                  {input.asset} ({input.code})
                </span>
                <span className="mt-0.5 block truncate text-xs text-neutral-400">
                  Snapshot positioning brief
                  {input.latestDate ? ` • As of ${input.latestDate}` : ""}
                </span>
              </span>

              {cached !== null && (
                <Badge
                  variant="outline"
                  className={clsx(
                    "ml-2 border-neutral-700",
                    cached
                      ? "text-neutral-300"
                      : "border-emerald-700/40 text-emerald-300"
                  )}
                >
                  {cached ? "From cache" : "Fresh"}
                </Badge>
              )}
            </DialogTitle>

            <DialogClose asChild>
              <Button
                variant="ghost"
                size="icon"
                className="shrink-0 text-neutral-300 hover:text-neutral-100"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </Button>
            </DialogClose>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-6">
            <MetricCard label="Latest Net" value={input.code==="USD"?fmtUsd(input.latestLargeUsd):fmtNum(input.latestNet)} />
            <MetricCard label={`Prior · ${input.periods?.report?.days??"—"}d`} value={input.code==="USD"?fmtUsd(input.periods?.report?.usd):fmtNum(input.periods?.report?.net)} />
            <MetricCard label="Exact 7d Δ" value={input.code==="USD"?fmtUsd(input.periods?.week?.usd):fmtNum(input.weeklyChange)} />
            <MetricCard label="Long %" value={fmtPct(input.longPct)} />
            <MetricCard label="Short %" value={fmtPct(input.shortPct)} />
            <MetricCard label="Net % OI" value={fmtPct(input.netPctOi)} />
            <MetricCard label="Move %" value={fmtPct(input.movePct)} />
          </div>

          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <MetricCard label="USD Directional" value={fmtUsd(input.latestLargeUsd)} />
            <MetricCard
              label="7d USD Δ"
              value={fmtUsd(input.weeklyLargeUsdChange)}
            />
            <MetricCard
              label="Reaction"
              value={input.reactionType ? input.reactionType : "N/A"}
            />
            <MetricCard
              label="Peer Score"
              value={fmtScore(input.peerRanking?.score ?? null)}
            />
          </div>

          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <MetricCard
              label="Peer Rank"
              value={
                input.peerRanking?.rank != null && input.peerRanking?.totalPeers != null
                  ? `${input.peerRanking.rank}/${input.peerRanking.totalPeers}`
                  : "N/A"
              }
            />
            <MetricCard
              label="Preferred Side"
              value={input.peerRanking?.sideBias ?? "N/A"}
            />
            <MetricCard
              label="Synthetic USD"
              value={input.syntheticUsd?.sideBias ?? "N/A"}
            />
            <MetricCard
              label="Top Setup"
              value={
                input.pairIdeas?.topSetups?.[0]
                  ? `${input.pairIdeas.topSetups[0].direction} ${input.pairIdeas.topSetups[0].pair}`
                  : "N/A"
              }
            />
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 pr-3 [scrollbar-gutter:stable]">
          <div className="mx-auto w-full max-w-prose rounded-2xl border border-neutral-800/70 bg-neutral-900/35 p-4 sm:p-5">
            {busy && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-sm text-neutral-300">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Thinking</span>
                  <ThinkingDots />
                </div>
                <SkeletonLine />
                <SkeletonLine />
                <SkeletonLine />
                <SkeletonLine short />
              </div>
            )}

            {!busy && error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
                {error}
              </div>
            )}

            {!busy && !error && (
              <>
                {text ? (
                  <RenderBrief text={text} />
                ) : (
                  <div className="text-sm text-neutral-400">—</div>
                )}
              </>
            )}
          </div>
        </div>

        <DialogFooter className="shrink-0 border-t border-neutral-800/70 bg-neutral-950/70 px-5 py-3">
          <div className="flex w-full items-center justify-between gap-3">
            <div className="text-[11px] text-neutral-500">
              Snapshot positioning + indexed reaction + inferred USD + tradable pair ideas.
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void run(true)}
                className="border-neutral-700 bg-neutral-900 hover:bg-neutral-800"
                size="sm"
              >
                <RefreshCw className="mr-2 h-3.5 w-3.5" />
                {busy ? "Thinking…" : "Refresh"}
              </Button>

              <Button
                variant="ghost"
                size="sm"
                disabled={!text}
                onClick={() => {
                  if (text) void navigator.clipboard?.writeText(text).catch(() => {});
                }}
                className={clsx(
                  "text-neutral-300 hover:text-neutral-100",
                  !text && "opacity-50"
                )}
              >
                <Copy className="mr-2 h-4 w-4" />
                Copy
              </Button>
            </div>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
