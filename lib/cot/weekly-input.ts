import type { MarketInfo } from "@/lib/cot/markets";

export type TestSnapshotRow = {
  strength?:import("@/lib/cot/fx-comparison").FxReview;
  contributions?:Contribution[];
  market_code: string;
  key: string;
  code: string;
  name: string;
  group: MarketInfo["group"] | "OTHER";
  category: string | null;
  date: string | null;

  longPct: number | null;
  prevLongPct: number | null;
  shortPct: number | null;
  prevShortPct: number | null;

  marketBias: string | null;
  sentiment: string | null;

  netContracts: number | null;
  prevNet: number | null;
  changePct: number | null;
  periods?:import("@/lib/cot/periods").Periods;
  reportChange:number|null;
  weeklyChange: number | null;
  netPctOi: number | null;

  usdDirectional: number | null;
  prevUsdDirectional: number | null;

  bias?: string | null;
  reportPrice?: number | null;
  releasePrice?: number | null;
  movePct?: number | null;
  priceDirection?: string | null;
  reaction?: string | null;
};

type FxScoreRow = {
  code: string;
  name: string;
  totalScore: number;
  positioningScore: number;
  reactionScore: number;
  usdFlowScore: number;
  relativeMoveScore: number;
  rank: number;
  sideBias: "long" | "short" | "avoid";
  reactionType: "confirmation" | "fade" | null;
  movePct: number | null;
};

type PairIdea = {
  pair: string;
  direction: "long" | "short";
  longCode: string;
  shortCode: string;
  scoreGap: number;
  rationale: string;
};

const EXCLUDED_FX_CODES = new Set(["MXN","USD"]);

const STANDARD_FX_PAIRS = new Set([
  "EURUSD",
  "GBPUSD",
  "AUDUSD",
  "NZDUSD",
  "USDJPY",
  "USDCAD",
  "USDCHF",
  "EURGBP",
  "EURJPY",
  "EURAUD",
  "EURNZD",
  "EURCAD",
  "EURCHF",
  "GBPJPY",
  "GBPAUD",
  "GBPNZD",
  "GBPCAD",
  "GBPCHF",
  "AUDJPY",
  "AUDNZD",
  "AUDCAD",
  "AUDCHF",
  "NZDJPY",
  "NZDCAD",
  "NZDCHF",
  "CADJPY",
  "CADCHF",
  "CHFJPY",
]);

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

export function isFxRow(row: TestSnapshotRow) {
  return row.group === "FX";
}

export function isScoredFxRow(row: TestSnapshotRow) {
  return row.group === "FX" && !EXCLUDED_FX_CODES.has(row.code);
}

export function getIndexedPath(row: TestSnapshotRow) {
  if (!isFxRow(row)) {
    return {
      report: row.reportPrice,
      release: row.releasePrice,
      isIndexed: false,
    };
  }

  if (row.reportPrice == null || row.releasePrice == null || row.reportPrice === 0) {
    return {
      report: null,
      release: null,
      isIndexed: true,
    };
  }

  return {
    report: 100,
    release: (row.releasePrice / row.reportPrice) * 100,
    isIndexed: true,
  };
}

export function expectedDirectionFromSentiment(
  sentiment: string | null | undefined,
  bias: string | null | undefined
): "up" | "down" | null {
  const s = (sentiment ?? "").toLowerCase();
  const b = (bias ?? "").toLowerCase();

  if (s.includes("increasing bullish")) return "up";
  if (s.includes("less bullish")) return "down";
  if (s.includes("increasing bearish")) return "down";
  if (s.includes("less bearish")) return "up";

  if (s.includes("flat bullish")) return "up";
  if (s.includes("flat bearish")) return "down";

  if (b === "bullish") return "up";
  if (b === "bearish") return "down";

  return null;
}

export function deriveShiftAwareReaction(row: TestSnapshotRow): "confirmation" | "fade" | null {
  if(row.code==="USD")return row.reaction==="confirmation"||row.reaction==="fade"?row.reaction:null;
  const expected = expectedDirectionFromSentiment(row.sentiment, row.marketBias ?? row.bias);
  const actual = row.priceDirection;

  if (!expected || !actual || actual === "flat") return null;
  return expected === actual ? "confirmation" : "fade";
}

export function reactionLabel(row: TestSnapshotRow) {
  const derived = deriveShiftAwareReaction(row);
  if (!derived) return row.reaction==="neutral"?"Neutral":"—";
  return derived === "confirmation" ? "Confirmation" : "Fade";
}

export function buildFxScores(allRows: TestSnapshotRow[]): FxScoreRow[] {
  const fxRows = allRows.filter(isScoredFxRow);
  if (!fxRows.length) return [];

  const maxAbsMove = Math.max(
    0.25,
    ...fxRows.map((r) => Math.abs(r.movePct ?? 0))
  );

  const comparable = fxRows.every(r=>r.date===fxRows[0].date && r.periods?.report?.from===fxRows[0].periods?.report?.from &&
    r.usdDirectional!=null && r.prevUsdDirectional!=null);
  const maxAbsUsdFlow = Math.max(
    500_000_000,
    ...fxRows.map((r) =>
      Math.abs(
        r.usdDirectional != null && r.prevUsdDirectional != null
          ? r.usdDirectional - r.prevUsdDirectional
          : 0
      )
    )
  );

  const scored = fxRows.map((row) => {
    const reactionType = deriveShiftAwareReaction(row);
    const movePct = row.movePct ?? 0;
    const netPctOi = row.netPctOi ?? 0;
    const usdFlowChange =
      row.usdDirectional != null && row.prevUsdDirectional != null
        ? row.usdDirectional - row.prevUsdDirectional
        : 0;

    const positioningScore = clamp(netPctOi / 5, -3, 3);

    let reactionScore = 0;
    if (reactionType === "confirmation") {
      reactionScore = movePct >= 0 ? 2.5 : -2.5;
    } else if (reactionType === "fade") {
      reactionScore = movePct >= 0 ? 1.25 : -1.25;
    }

    const usdFlowScore = comparable ? clamp((usdFlowChange / maxAbsUsdFlow) * 3, -3, 3) : 0;
    const relativeMoveScore = clamp((movePct / maxAbsMove) * 3, -3, 3);

    const totalScore =
      positioningScore * 0.3 +
      reactionScore * 0.3 +
      usdFlowScore * 0.2 +
      relativeMoveScore * 0.2;

    let sideBias: "long" | "short" | "avoid" = "avoid";
    if (totalScore >= 1) sideBias = "long";
    else if (totalScore <= -1) sideBias = "short";

    return {
      code: row.code,
      name: row.name,
      totalScore,
      positioningScore,
      reactionScore,
      usdFlowScore,
      relativeMoveScore,
      rank: 0,
      sideBias,
      reactionType,
      movePct: row.movePct ?? null,
    };
  });

  return scored;
}

export type Contribution={code:string;net:number;prior:number|null;week:number|null};
export function contributions(rows:TestSnapshotRow[],date:string,from?:string){
  const currencies=["AUD","CAD","CHF","EUR","GBP","JPY","NZD"];
  const legs=currencies.flatMap(code=>rows.filter(r=>r.code===code&&r.date===date));
  if(legs.length!==7||new Set(legs.map(r=>r.code)).size!==7||legs.some(r=>!Number.isFinite(r.usdDirectional)))return [];
  return legs.map(r=>{
    const p=r.periods;
    return {code:r.code,net:-r.usdDirectional!,
      prior:p?.report && p.report.from===from && p.report.usd!=null?-p.report.usd:null,
      week:p?.week?.usd!=null?-p.week.usd:null};
  }).sort((a,b)=>Math.abs(b.prior??0)-Math.abs(a.prior??0));
}
export function basketReaction(change:number|null|undefined,move:number|null|undefined){
  if(move==null||!Number.isFinite(move)||change==null||!Number.isFinite(change))return null;
  if(Math.abs(move)<0.05||change===0)return "neutral";
  return Math.sign(move)===Math.sign(change)?"confirmation":"fade";
}
export function buildSyntheticUsdScore(nonUsdScores: FxScoreRow[],row?:TestSnapshotRow): FxScoreRow | null {
  if(!row || nonUsdScores.length!==7 || row.usdDirectional==null)return null;
  const reactionType=deriveShiftAwareReaction(row);
  const move=row.movePct??0;
  const positioningScore=clamp(((row.longPct??50)-50)/5,-3,3);
  const reactionScore=Math.sign(move)*(reactionType==="confirmation"?2.5:reactionType==="fade"?1.25:0);
  const usdFlowScore=clamp((row.periods?.report?.usd??0)/1e9,-3,3);
  const relativeMoveScore=row.reaction==="neutral"?0:clamp(move/Math.max(.25,...nonUsdScores.map(s=>Math.abs(s.movePct??0)))*3,-3,3);
  const totalScore=positioningScore*.3+reactionScore*.3+usdFlowScore*.2+relativeMoveScore*.2;
  return {code:"USD",name:row.name,totalScore,positioningScore,reactionScore,usdFlowScore,
    relativeMoveScore,rank:0,sideBias:totalScore>=1?"long":totalScore<=-1?"short":"avoid",
    reactionType,movePct:row.movePct??null};
}

export function rankCurrencyScores(baseScores: FxScoreRow[]): FxScoreRow[] {
  const ranked = [...baseScores].sort((a, b) => b.totalScore - a.totalScore);
  return ranked.map((row, idx) => ({
    ...row,
    rank: idx + 1,
  }));
}

export function resolveTradablePair(
  longCode: string,
  shortCode: string
): { pair: string; direction: "long" | "short" } | null {
  const direct = `${longCode}${shortCode}`;
  if (STANDARD_FX_PAIRS.has(direct)) {
    return { pair: direct, direction: "long" };
  }

  const inverse = `${shortCode}${longCode}`;
  if (STANDARD_FX_PAIRS.has(inverse)) {
    return { pair: inverse, direction: "short" };
  }

  return null;
}

export function buildTopPairIdeas(scores: FxScoreRow[]): PairIdea[] {
  if (scores.length < 2) return [];

  const strongest = scores.slice(0, Math.min(5, scores.length));
  const weakest = [...scores].reverse().slice(0, Math.min(5, scores.length));

  const ideas: PairIdea[] = [];

  for (const strong of strongest) {
    for (const weak of weakest) {
      if (strong.code === weak.code) continue;

      const scoreGap = strong.totalScore - weak.totalScore;
      if (scoreGap <= 0) continue;

      const resolved = resolveTradablePair(strong.code, weak.code);
      if (!resolved) continue;

      const rationale = `${strong.code} ranks stronger than ${weak.code} on positioning, indexed reaction, and inferred USD-flow-relative logic.`;

      ideas.push({
        pair: resolved.pair,
        direction: resolved.direction,
        longCode: strong.code,
        shortCode: weak.code,
        scoreGap,
        rationale,
      });
    }
  }

  const unique = new Map<string, PairIdea>();
  for (const idea of ideas.sort((a, b) => b.scoreGap - a.scoreGap)) {
    const key = `${idea.pair}:${idea.direction}`;
    if (!unique.has(key)) unique.set(key, idea);
  }

  return Array.from(unique.values()).slice(0, 5);
}

export function buildSnapshotAnalysisInput(
  row: TestSnapshotRow,
  allRows: TestSnapshotRow[],
  range: string,
  allCurrencyScores: FxScoreRow[],
  topPairIdeas: PairIdea[],
  syntheticUsd: FxScoreRow | null
): CotAnalysisInput {
  const isFx = isScoredFxRow(row)||row.code==="USD";
  const usdRow=allRows.find(r=>r.code==="USD"&&r.date===row.date);
  const fxPeers = allRows.filter((r) => isScoredFxRow(r) && r.code !== row.code);

  const confirmationCount = fxPeers.filter(
    (r) => deriveShiftAwareReaction(r) === "confirmation"
  ).length;

  const fadeCount = fxPeers.filter(
    (r) => deriveShiftAwareReaction(r) === "fade"
  ).length;

  const current = allCurrencyScores.find((x) => x.code === row.code) ?? null;

  const strongerPeers = current
    ? allCurrencyScores
        .filter((s) => s.code !== row.code && s.code !== "USD" && s.totalScore > current.totalScore)
        .slice(0, 3)
        .map((s) => s.code)
    : [];

  const weakerPeers = current
    ? [...allCurrencyScores]
        .filter((s) => s.code !== row.code && s.code !== "USD" && s.totalScore < current.totalScore)
        .slice(-3)
        .map((s) => s.code)
    : [];

  const path = getIndexedPath(row);
  const weeklyUsdDirectionalChange = row.periods?.week?.usd ?? null;

  const reactionType = deriveShiftAwareReaction(row);

  const relevantPairIdeas = isFx
    ? topPairIdeas.filter(
        (p) => p.longCode === row.code || p.shortCode === row.code
      )
    : [];

  return {
    basket:usdRow,
    asset: row.name,
    code: row.code,
    group: row.group,
    range,
    latestDate: row.date,

    latestNet: row.netContracts,
    prevNet: row.prevNet,
    strength:row.strength,
    periods:row.periods,
    weeklyChange: row.weeklyChange,
    weeklyLongChange:row.periods?.week?.long??null,
    weeklyShortChange:row.periods?.week?.short??null,
    weeklyOiChange:row.periods?.week?.oi??null,

    longPct: row.longPct,
    shortPct: row.shortPct,
    netPctOi: row.netPctOi,

    latestLargeUsd: row.usdDirectional,
    weeklyLargeUsdChange: weeklyUsdDirectionalChange,

    indexedReportPrice: path.isIndexed ? path.report : null,
    indexedReleasePrice: path.isIndexed ? path.release : null,
    reportPrice: row.reportPrice,
    releasePrice: row.releasePrice,
    movePct: row.movePct,
    priceDirection: row.priceDirection,
    reactionType,
    isFx,

    crossMarket: isFx
      ? {
          peerCount: fxPeers.length,
          confirmationCount,
          fadeCount,
          strongerPeers,
          weakerPeers,
          summary:
            fxPeers.length > 0
              ? `${confirmationCount} FX confirmations and ${fadeCount} fades across peers for this report, excluding MXN.`
              : null,
        }
      : null,

    peerRanking: isFx && current
      ? {
          rank: current.rank,
          totalPeers: allCurrencyScores.length,
          score: current.totalScore,
          positioningScore: current.positioningScore,
          reactionScore: current.reactionScore,
          usdFlowScore: current.usdFlowScore,
          relativeMoveScore: current.relativeMoveScore,
          strongestPeers: allCurrencyScores.slice(0, 3).map((s) => s.code),
          weakestPeers: [...allCurrencyScores].slice(-3).map((s) => s.code),
          sideBias: current.sideBias,
          summary: `${row.code} ranks ${current.rank}/${allCurrencyScores.length} across the tradable FX complex including synthetic USD, excluding MXN.`,
        }
      : null,

    syntheticUsd: syntheticUsd
      ? {
          included: true,
          score: syntheticUsd.totalScore,
          sideBias: syntheticUsd.sideBias,
          reactionType: syntheticUsd.reactionType,
          summary: `Synthetic USD is inferred from the inverse FX basket and currently has a ${syntheticUsd.sideBias} bias.`,
        }
      : null,

    pairIdeas: isFx
      ? {
          topSetups: relevantPairIdeas.map((idea) => ({
            pair: idea.pair,
            direction: idea.direction,
            longCode: idea.longCode,
            shortCode: idea.shortCode,
            scoreGap: idea.scoreGap,
            rationale: idea.rationale,
          })),
          summary:
            relevantPairIdeas.length > 0
              ? `${relevantPairIdeas.length} top-ranked tradable pair idea(s) involve ${row.code}.`
              : `${row.code} is not currently in the top-ranked tradable pair list.`,
        }
      : null,

    notes:row.code==="USD"?"Inferred USD basket. Units are USD millions for contract fields, USD for notional fields.":
      "Snapshot-based analysis using currently available fields only: net change, long/short %, net % OI, USD directional exposure, indexed report-to-release reaction, peer ranking, synthetic USD inference, and tradable pair ideas. MXN excluded from FX comparison.",
  };
}

export type CotAnalysisInput = {
  strength?:import("@/lib/cot/fx-comparison").FxReview;
  basket?:Partial<TestSnapshotRow>;
  periods?: import("@/lib/cot/periods").Periods;
  asset: string;
  code: string;
  group?: string | null;
  range?: string | null;
  latestDate?: string | null;

  latestNet?: number | null;
  prevNet?: number | null;
  weeklyChange?: number | null;

  longPct?: number | null;
  shortPct?: number | null;
  netPctOi?: number | null;
  openInterest?: number | null;

  largeLong?: number | null;
  largeShort?: number | null;
  grossContracts?: number | null;
  netPctGross?: number | null;

  weeklyLongChange?: number | null;
  weeklyShortChange?: number | null;
  weeklyOiChange?: number | null;

  latestLargeUsd?: number | null;
  latestSmallUsd?: number | null;
  latestCommUsd?: number | null;
  weeklyLargeUsdChange?: number | null;

  indexedReportPrice?: number | null;
  indexedReleasePrice?: number | null;
  reportPrice?: number | null;
  releasePrice?: number | null;
  movePct?: number | null;
  priceDirection?: string | null;
  reactionType?: string | null;
  isFx?: boolean | null;

  netRangePct?: number | null;
  usdRangePct?: number | null;
  oiVsAvgPct?: number | null;

  crossMarket?: {
    peerCount?: number | null;
    confirmationCount?: number | null;
    fadeCount?: number | null;
    strongerPeers?: string[];
    weakerPeers?: string[];
    summary?: string | null;
  } | null;

  peerRanking?: {
    rank?: number | null;
    totalPeers?: number | null;
    score?: number | null;
    positioningScore?: number | null;
    reactionScore?: number | null;
    usdFlowScore?: number | null;
    relativeMoveScore?: number | null;
    strongestPeers?: string[];
    weakestPeers?: string[];
    sideBias?: "long" | "short" | "avoid" | null;
    summary?: string | null;
  } | null;

  syntheticUsd?: {
    included?: boolean | null;
    score?: number | null;
    sideBias?: "long" | "short" | "avoid" | null;
    reactionType?: "confirmation" | "fade" | null;
    summary?: string | null;
  } | null;

  pairIdeas?: {
    topSetups?: Array<{
      pair: string;
      direction: "long" | "short";
      longCode: string;
      shortCode: string;
      scoreGap: number | null;
      rationale: string;
    }>;
    summary?: string | null;
  } | null;

  notes?: string | null;
};

export function fmtNum(v?: number | null): string {
  if (v == null || !Number.isFinite(v)) return "N/A";
  return v.toLocaleString();
}

export function fmtPct(v?: number | null): string {
  if (v == null || !Number.isFinite(v)) return "N/A";
  return `${v.toFixed(2)}%`;
}

export function fmtScore(v?: number | null): string {
  if (v == null || !Number.isFinite(v)) return "N/A";
  return v.toFixed(2);
}

export function fmtUsd(v?: number | null): string {
  if (v == null || !Number.isFinite(v)) return "N/A";
  const sign = v < 0 ? "-" : "";
  const abs = Math.abs(v);
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}k`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function buildLeanPrompt(input: CotAnalysisInput) {
  const compact = {
    basket: input.basket,
    asset: input.asset,
    code: input.code,
    group: input.group ?? null,
    range: input.range ?? null,
    isFx: input.isFx ?? null,
    latestDate: input.latestDate ?? null,
    strength: input.strength,
    periods: input.periods ?? null,

    latestNet: input.latestNet ?? null,
    prevNet: input.prevNet ?? null,
    weeklyChange: input.weeklyChange ?? null,

    longPct: input.longPct ?? null,
    shortPct: input.shortPct ?? null,
    netPctOi: input.netPctOi ?? null,
    openInterest: input.openInterest ?? null,

    largeLong: input.largeLong ?? null,
    largeShort: input.largeShort ?? null,
    grossContracts: input.grossContracts ?? null,
    netPctGross: input.netPctGross ?? null,

    weeklyLongChange: input.weeklyLongChange ?? null,
    weeklyShortChange: input.weeklyShortChange ?? null,
    weeklyOiChange: input.weeklyOiChange ?? null,

    latestLargeUsd: input.latestLargeUsd ?? null,
    latestSmallUsd: input.latestSmallUsd ?? null,
    latestCommUsd: input.latestCommUsd ?? null,
    weeklyLargeUsdChange: input.weeklyLargeUsdChange ?? null,

    indexedReportPrice: input.indexedReportPrice ?? null,
    indexedReleasePrice: input.indexedReleasePrice ?? null,
    reportPrice: input.reportPrice ?? null,
    releasePrice: input.releasePrice ?? null,
    movePct: input.movePct ?? null,
    priceDirection: input.priceDirection ?? null,
    reactionType: input.reactionType ?? null,

    netRangePct: input.netRangePct ?? null,
    usdRangePct: input.usdRangePct ?? null,
    oiVsAvgPct: input.oiVsAvgPct ?? null,

    crossMarket: input.crossMarket ?? null,
    peerRanking: input.peerRanking ?? null,
    syntheticUsd: input.syntheticUsd ?? null,
    pairIdeas: input.pairIdeas ?? null,
    notes: input.notes ?? null,
  };

  const jsonBlock = JSON.stringify(compact, null, 2);

  return [
    "You are a senior macro strategist and futures positioning analyst.",
    "Use only the provided JSON facts.",
    "Do not invent missing data.",
    "Be concise, analytical, and trader-relevant.",
    "",
    "JSON INPUT:",
    "```json",
    jsonBlock,
    "```",
    "",
    "Interpretation priorities:",
    "For FX with strength data, give one dated comparison of MT5 strength versus COT under Relative strength. Prior, week and month mean prior report, exact 7 days and 28 days ending on the position date. These are separate from the subsequent release reaction. Rank is out of 8 by average signed % against seven currencies. vsUsd is the signed USD leg, cross averages six non-USD peers, wins counts positive crosses. For USD use basket only. Compare matched net contract change (flow) with USD and cross performance separately. Distinguish net exposure from changes, note conflicting windows and avoid universal weakness/strength claims. Never infer covering, trapped traders or liquidation from divergence alone. Omit missing comparisons.",
    "1. Give the net change since periods.report.from and the exact seven-day change since periods.target with dates and signed values. If periods.week is null say no exact weekly comparison. When they coincide state it once.",
    "2. Use the actual report.days and weekdays (Mon-Fri, holidays included). Explain whether short-term and weekly changes agree or diverge. Do not add overlapping changes or infer acceleration from unequal intervals. Decompose long and short changes only where supplied. USD exposure can also change with price.",
    "Prices are daily proxies, not intraday reactions. If unavailable, do not infer confirmation or a fade.",
    "3. Judge crowding/stretch using netPctOi, netPctGross, netRangePct, usdRangePct, and oiVsAvgPct only where available.",
    "4. Compare positioning with price reaction into release.",
    "5. For FX, prioritise indexed currency interpretation over raw pair interpretation.",
    "6. Emphasise whether price action confirmed or faded the positioning read, and whether USD directional flow improved or deteriorated.",
    "7. Use peerRanking and crossMarket to compare this currency against peers.",
    "Use basket.usdDirectional and periods.report.usd / week.usd in dollars for inferred USD. Basket net and long/short fields are USD millions, never contract counts. Distinguish net positioning from composite rank. Explain concentration using contributions. Use the supplied reaction and respect neutral or unavailable readings.",
    "9. State clearly whether the currency is better used from the long side, short side, or avoided as middle-of-pack.",
    "10. If pairIdeas are present, mention the most relevant tradable setups using standard pair notation and whether the symbol is a long or short.",
    "",
    "Write the output in these exact sections:",
    "### Positioning summary",
    "### Since the last report and over seven days",
    "### Crowd / stretch assessment",
    "### Price reaction into release",
    "### Relative strength / cross-market read",
    "### Pair construction ideas",
    "### Trading takeaway",
    "",
    "Rules:",
    "- Write 9 to 12 bullets total.",
    "- No filler.",
    "- Complete all sections.",
    "- Keep each bullet concrete and fairly short.",
  ].join("\n");
}

