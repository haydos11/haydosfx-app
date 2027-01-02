import {strengthDigest,type FxReview} from "./fx-comparison";
import {policyAsOf} from "@/lib/economy/policy";
import { readSnapshot } from "./read-snapshot";
import type { Periods } from "./periods";
import crypto from "crypto";
import { getCotStore } from "@/lib/cot/store";


export const runtime = "nodejs";

export const ANALYSIS_PROMPT_VERSION = "cot_snapshot_v1";
export const DIGEST_VERSION = "cot_digest_v1";
export const DIGEST_MODEL =
  process.env.COT_DIGEST_MODEL ||
  process.env.NEWS_MODEL ||
  "gpt-5.4-mini";

const OPENAI_HOST = process.env.OPENAI_BASE_URL || "https://api.openai.com";
const TIMEOUT_MS = Number(process.env.COT_DIGEST_TIMEOUT_MS ?? 60000);

export type CachedAnalysisRow = {
  id: string;
  asset_code: string;
  asset_name: string;
  analysis_date: string;
  prompt_version: string;
  model: string;
  status: "processing" | "completed" | "failed";
  input_hash: string;
  result_text: string | null;
  updated_at: string;
  source: string | null;
};

export type DigestRow = {
  id: string;
  analysis_date: string;
  prompt_version: string;
  digest_version: string;
  model: string;
  status: "processing" | "completed" | "failed";
  source_row_count: number;
  input_hash: string;
  source_summary: unknown;
  digest_text: string | null;
  trade_ideas_text: string | null;
  discord_text: string | null;
  posted_to_discord_at: string | null;
  discord_response: unknown;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

type OpenAIMessageChoice = { message?: { content?: string } };
type OpenAIBlockPiece = { text?: string };
type OpenAIBlock = { content?: OpenAIBlockPiece[] };
type OpenAIResponsesJson = {
  output_text?: string;
  output?: OpenAIBlock[];
  choices?: OpenAIMessageChoice[];
  status?: string;
  incomplete_details?: { reason?: string };
} & Record<string, unknown>;

function sha1(s: string) {
  return crypto.createHash("sha1").update(s).digest("hex");
}

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(",")}}`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function extractText(data: unknown): string {
  if (!isRecord(data)) return "";

  const ot = data["output_text"];
  if (typeof ot === "string" && ot.trim()) return ot.trim();

  const output = data["output"];
  if (Array.isArray(output)) {
    const parts: string[] = [];
    for (const blk of output) {
      const content = isRecord(blk) ? (blk["content"] as unknown) : undefined;
      if (Array.isArray(content)) {
        for (const piece of content) {
          const txt = isRecord(piece) ? (piece["text"] as unknown) : undefined;
          if (typeof txt === "string" && txt.trim()) parts.push(txt.trim());
        }
      }
    }
    if (parts.length) return parts.join("\n");
  }

  const choices = data["choices"];
  if (Array.isArray(choices) && choices.length) {
    const first = choices[0];
    const msg = isRecord(first) ? (first["message"] as unknown) : undefined;
    const content = isRecord(msg) ? (msg["content"] as unknown) : undefined;
    if (typeof content === "string" && content.trim()) return content.trim();
  }

  return "";
}

async function callOpenAI({
  apiKey,
  instructions,
  input,
  signal,
}: {
  apiKey: string;
  instructions: string;
  input: string;
  signal: AbortSignal;
}): Promise<string> {
  const res = await fetch(`${OPENAI_HOST}/v1/responses`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: DIGEST_MODEL,
      instructions,
      input,
      max_output_tokens: 2200,
      reasoning: { effort: "medium" },
      store: false,
    }),
    signal,
  });

  const json = (await res.json().catch(() => null)) as OpenAIResponsesJson | null;
  if (!res.ok) {
    throw new Error(
      `LLM ${res.status}: ${json ? JSON.stringify(json) : "unknown error"}`
    );
  }

  const text = extractText(json ?? {});
  if (!text) throw new Error("No digest text returned from model");
  return text.trim();
}

export async function getLatestAnalysisDate(): Promise<string | null> {
  const supabase = getCotStore();
  const { data, error } = await supabase
    .from("cot_analysis_cache")
    .select("analysis_date")
    .eq("status", "completed")
    .eq("prompt_version", ANALYSIS_PROMPT_VERSION)
    .order("analysis_date", { ascending: false })
    .limit(1);

  if (error) throw error;
  return data?.[0]?.analysis_date ?? null;
}

export async function getCompletedAnalysesForDate(analysisDate: string) {
  const supabase = getCotStore();
  const { data, error } = await supabase
    .from("cot_analysis_cache")
    .select(
      "id, asset_code, asset_name, analysis_date, prompt_version, model, status, input_hash, result_text, updated_at, source"
    )
    .eq("analysis_date", analysisDate)
    .eq("status", "completed")
    .eq("prompt_version", ANALYSIS_PROMPT_VERSION)
    .order("asset_code", { ascending: true });

  if (error) throw error;
  return (data ?? []) as CachedAnalysisRow[];
}

export async function getDigestRow(analysisDate: string) {
  const supabase = getCotStore();
  const { data, error } = await supabase
    .from("cot_analysis_digest")
    .select("*")
    .eq("analysis_date", analysisDate)
    .eq("prompt_version", ANALYSIS_PROMPT_VERSION)
    .eq("digest_version", DIGEST_VERSION)
    .maybeSingle();

  if (error) throw error;
  return (data ?? null) as DigestRow | null;
}

function splitDigestSections(fullText: string) {
  const lines = fullText.split(/\r?\n/);
  const tradeIdeaStart = lines.findIndex((line) =>
    /^###\s+(best trade ideas|trade ideas)/i.test(line.trim())
  );

  if (tradeIdeaStart === -1) {
    return {
      digestText: fullText.trim(),
      tradeIdeasText: "",
    };
  }

  const tradeLines: string[] = [];
  for (let i = tradeIdeaStart; i < lines.length; i += 1) {
    tradeLines.push(lines[i]);
  }

  return {
    digestText: fullText.trim(),
    tradeIdeasText: tradeLines.join("\n").trim(),
  };
}

function buildDiscordText(analysisDate: string, fullText: string) {
  const header = `**FX positioning · as of ${analysisDate}**`;
  const body = fullText.trim();
  return `${header}\n\n${body}`;
}

// Net contract changes are scaled by each contract's current open interest.
// Greedy selection preserves the largest spread, then excludes both legs.
function crossWatchlist(rows:{code:string;periods?:Periods}[],date:string) {
  const order=["EUR","GBP","AUD","NZD","CAD","CHF","JPY"];
  const fx=rows.filter(r=>order.includes(r.code));
  const heading="### Best trade ideas · COT watchlist";
  const from=fx[0]?.periods?.report?.from;
  if(!from || fx.some(r=>r.periods?.date!==date || r.periods.report?.from!==from))
    return heading+"\nNo comparable FX report window.";
  const flows=fx.flatMap(({code,periods:p})=>{
    const oi=p?.currentOi, net=p?.report?.net;
    if(!oi || oi<=0 || !Number.isFinite(oi) || net==null || !Number.isFinite(net)) return [];
    const week=p?.week;
    return [{code,flow:100*net/oi,weekly:week?.days===7 && week.net!=null &&
      Number.isFinite(week.net) ? 100*week.net/oi : null}];
  });
  const candidates=flows.flatMap(a=>flows.filter(b=>a.flow>0 && b.flow<0 && a.flow-b.flow>=0.5)
    .map(b=>({a,b,gap:a.flow-b.flow}))).sort((x,y)=>y.gap-x.gap);
  const used=new Set<string>();
  const lines:string[]=[];
  for(const {a,b,gap} of candidates){
    if(used.has(a.code)||used.has(b.code)) continue;
    const long=order.indexOf(a.code)<order.indexOf(b.code);
    const symbol=long?a.code+b.code:b.code+a.code;
    const weekly=a.weekly==null||b.weekly==null?"7d unavailable":
      from===fx[0].periods?.target?"7d same window":
      a.weekly>b.weekly?"7d aligned":a.weekly<b.weekly?"7d opposed":"7d flat";
    lines.push(`- ${long?"Long":"Short"} ${symbol} — ${a.code} +${a.flow.toFixed(2)}% vs ${b.code} ${b.flow.toFixed(2)}% · gap ${gap.toFixed(2)} pp · ${weekly}`);
    used.add(a.code); used.add(b.code);
  }
  return [heading,"Net change as % of open interest · opposite flows, minimum 0.50 pp gap.",
    ...(lines.length?lines:["No qualifying crosses with available data."]),
    "Watchlist only. Separate currencies can still move together. Check total exposure and your trading plan."].join("\n");
}

function usdSection(row?:import("./weekly-input").TestSnapshotRow){
  if(!row)return "**Inferred USD** · Waiting for a complete seven-currency basket.\n\n";
  const money=(n?:number|null)=>n==null?"n/a":(n>0?"+":n<0?"−":"")+"$"+(Math.abs(n)/1e9).toFixed(2)+"bn";
  const legs=row.contributions?.filter(c=>c.prior!=null)??[];
  const delta=row.periods?.report?.usd;
  const breadth=legs.filter(c=>Math.sign(c.prior!)===Math.sign(delta??0)).length;
  const move=row.movePct;
  return ["**Inferred USD · "+(row.sentiment??"unavailable")+"**",
    "Net "+money(row.usdDirectional)+" · prior "+money(delta)+" · 7d "+money(row.periods?.week?.usd),
    move==null?"Reaction unavailable":"MT5 index "+(move>0?"+":"")+move.toFixed(2)+"% · "+(row.reaction??"unavailable"),
    legs.length===7 && delta ? breadth+"/7 moved with the shift · largest changes "+legs.slice(0,2).map(l=>l.code+" "+money(l.prior)).join(", "):"",
    "",""].join("\n");
}
export async function generateDigest({
  basket: suppliedBasket,
  weeklyCodes,
  periodRows,
  analysisDate,
  force = false,
}: {
  analysisDate?: string;
  force?: boolean;
  weeklyCodes?: string[];
  basket?:import("./weekly-input").TestSnapshotRow;
  periodRows?: {code:string;periods?:Periods;strength?:FxReview}[];
}) {
  const dateToUse = analysisDate ?? (await getLatestAnalysisDate());
  if (!dateToUse) {
    throw new Error("No completed cached analyses found yet.");
  }

  const completed=await getCompletedAnalysesForDate(dateToUse);
  const rows=weeklyCodes?completed.filter(r=>weeklyCodes.includes(r.asset_code)):completed;
  if (weeklyCodes && (rows.length !== weeklyCodes.length ||
      !weeklyCodes.every(code => rows.some(r => r.asset_code === code &&
        r.source === "cot_weekly_cron" && r.result_text?.trim())))) {
    throw new Error("Weekly analyses changed");
  }
  if (!rows.length) {
    throw new Error(`No completed cached analyses found for ${dateToUse}.`);
  }

  const live=periodRows?[]:(await readSnapshot()).rows;
  const basket=suppliedBasket??live.find(r=>r.code==="USD"&&r.date===dateToUse);
  const periodSource = periodRows ?? live.filter(r=>r.code!=="USD"&&
    r.date===dateToUse && rows.some(a=>a.asset_code===r.code));
  const policy=policyAsOf(dateToUse);
  const windows = periodSource.map(r=>({code:r.code,periods:r.periods,strength:r.strength})).sort((a,b)=>a.code.localeCompare(b.code));
  const inputHash = sha1(
    stableStringify({
      analysisDate: dateToUse, windows, basket:basket??null, crossSelection: 1, policy,
      promptVersion: ANALYSIS_PROMPT_VERSION,
      digestVersion: DIGEST_VERSION,
      rows: rows.map((row) => ({
        asset_code: row.asset_code,
        input_hash: row.input_hash,
        updated_at: row.updated_at,
      })),
    })
  );

  const existing = await getDigestRow(dateToUse);
  if (
    !force &&
    existing &&
    existing.status === "completed" &&
    existing.input_hash === inputHash &&
    existing.digest_text
  ) {
    return { row: existing, cached: true as const };
  }

  if (existing?.posted_to_discord_at) return {row:existing,cached:true as const};
  const compactRows = rows.map((row) => ({
    asset_code: row.asset_code,
    asset_name: row.asset_name,
    source: row.source ?? null,
    analysis: row.result_text ?? "",
  }));

  const instructions = [
    "You are a senior macro FX strategist writing an internal desk digest.",
    "Use only the supplied analyses, positioning and dated policy evidence. In the broad view mention a relevant decision or split once if it qualifies a cross comparison. Cite the date. Never infer causation, live pricing or trade instructions. Omit policy if empty.",
    "Separate net positioning from net change. Use strength (MT5 signed percentage moves ending on the positioning date) to flag the clearest conflict in risks. Compare vsUsd with cross (six non-USD peers), wins out of six, and rank out of eight. Prior, week and month are previous report, exact 7d and 28d respectively. Flow is the corresponding net change. No matched flow means no flow inference. Distinguish release reactions. Avoid broad weakness claims on resilient crosses and never assume a squeeze or liquidation. Do not repeat the numeric strength list.",
    "Do not invent data or mention missing currencies unless the evidence is present.",
    "Separate the prior report change from the exact seven-day change. Highlight divergences. Use positioning dates, never assume fixed reporting gaps. Avoid claims about missing weekly data, acceleration across uneven gaps or unverified price reactions.",
    "Prioritise relative strength, crowding risks, and broad USD implications.",
    "",
    "Write the output in these exact sections:",
    "### Broad desk view",
    "### Strongest currencies",
    "### Weakest currencies",
    "### Risks / crowded trades",
    "### Trading takeaway",
    "",
    "Rules:",
    "- Keep it sharp and institutional.",
    "- 10 to 16 bullets total.",
    "- Discuss individual currencies, broad USD exposure and crowding only. Do not name pairs, recommend trades or write a trade ideas section. The system appends a separate cross watchlist.",
    "- Do not use tables.",
  ].join("\n");

  const input = [
    `Analysis date: ${dateToUse}`,
    `Prompt version: ${ANALYSIS_PROMPT_VERSION}`,
    "",
    "Dated changes (authoritative where available):", JSON.stringify(windows??[]),
    "Inferred USD, authoritative. Use usdDirectional and period usd fields in dollars. Describe breadth. Respect neutral moves below 0.05%. Never count USD as an eighth independent report.",JSON.stringify(basket??null),
    "Past policy decisions (rates in %, change in bp): "+JSON.stringify(policy),
    "Cached analyses JSON:",
    "```json",
    JSON.stringify(compactRows, null, 2),
    "```",
  ].join("\n");

  const apiKey = process.env.OPENAI_API_KEY || "";
  if (!apiKey) throw new Error("Missing OPENAI_API_KEY");

  const ac = new AbortController();
  const to = setTimeout(() => ac.abort(), TIMEOUT_MS);

  try {
    const rawText = await callOpenAI({
      apiKey,
      instructions,
      input,
      signal: ac.signal,
    });

    const signed=(v:number|null|undefined)=>v==null?"n/a":v.toLocaleString("en-GB",{signDisplay:"exceptZero"});
    const p=windows?.[0]?.periods;
    const comparison=p?.report && windows.every(r=>r.periods?.report?.from===p.report?.from) ? [
      "**Net speculative contracts**",
      "Prior "+p.report.from+" → "+dateToUse+" ("+p.report.days+" calendar days, "+p.report.weekdays+" weekdays incl. holidays)",
      "7d baseline "+p.target+" · n/a = no exact comparison",
      ...windows.map(r=>r.code+"  ·  Prior "+signed(r.periods?.report?.net)+"  |  7d "+signed(r.periods?.week?.net)),
      ""
    ].join("\n")+"\n" : "";
    const commentary = rawText.split(/\r?\n/).filter(line =>
      !/\b(?:EUR|GBP|AUD|NZD|CAD|CHF|JPY|USD)[\/\-]?(?:EUR|GBP|AUD|NZD|CAD|CHF|JPY|USD)\b/i.test(line)
      && !/^###\s+(best )?trade ideas/i.test(line.trim())).join("\n").trim();
    const fullText = usdSection(basket) + comparison + strengthDigest(windows,dateToUse) + commentary + "\n\n" + crossWatchlist(windows,dateToUse);
    const { digestText, tradeIdeasText } = splitDigestSections(fullText);
    const discordText = buildDiscordText(dateToUse, fullText);

    const payload = {
      analysis_date: dateToUse,
      prompt_version: ANALYSIS_PROMPT_VERSION,
      digest_version: DIGEST_VERSION,
      model: DIGEST_MODEL,
      status: "completed",
      source_row_count: rows.length,
      input_hash: inputHash,
      source_summary: {
        windows,basket:basket??null,
        asset_codes: rows.map((r) => r.asset_code),
        row_count: rows.length,
      },
      digest_text: digestText,
      trade_ideas_text: tradeIdeasText,
      discord_text: discordText,
      last_error: null,
    };

    const supabase = getCotStore();
    const { data, error } = await supabase
      .from("cot_analysis_digest")
      .upsert(payload, {
        onConflict: "analysis_date,prompt_version,digest_version",
      })
      .select("*")
      .single();

    if (error) throw error;

    return { row: data as DigestRow, cached: false as const };
  } finally {
    clearTimeout(to);
  }
}

function chunkDiscordMessage(text: string, maxLen = 1800) {
  const chunks: string[] = [];
  const paragraphs = text.split(/\n\n+/);

  let current = "";
  for (const para of paragraphs) {
    const candidate = current ? `${current}\n\n${para}` : para;
    if (candidate.length <= maxLen) {
      current = candidate;
      continue;
    }

    if (current) {
      chunks.push(current);
      current = "";
    }

    if (para.length <= maxLen) {
      current = para;
      continue;
    }

    let remaining = para;
    while (remaining.length > maxLen) {
      chunks.push(remaining.slice(0, maxLen));
      remaining = remaining.slice(maxLen);
    }
    current = remaining;
  }

  if (current) chunks.push(current);
  return chunks;
}

export async function postDigestToDiscord({
  analysisDate,
  forceGenerate = false,
  reviewedText,
}: {
  analysisDate?: string;
  forceGenerate?: boolean;
  reviewedText?: string;
}) {
  const webhookUrl = process.env.DISCORD_WEEKLY_WEBHOOK_URL;
  if (!webhookUrl) {
    throw new Error("Missing DISCORD_WEEKLY_WEBHOOK_URL");
  }

  const row = reviewedText !== undefined && analysisDate
    ? await getDigestRow(analysisDate)
    : (await generateDigest({ analysisDate, force: forceGenerate })).row;
  if (!row || row.status !== "completed" || (reviewedText !== undefined && row.discord_text !== reviewedText)) {
    throw new Error("Draft changed. Reload and review before posting.");
  }
  if (row.posted_to_discord_at) throw new Error("This draft has already been posted.");

  if (!row.discord_text) {
    throw new Error("Digest has no Discord text to post.");
  }

  // Atomically reserve the draft across admin and scheduled callers.
  // An interrupted delivery stays reserved for manual reconciliation.
  const supabase = getCotStore();
  const parts = chunkDiscordMessage(row.discord_text);
  if (!parts.length || !row.discord_text.trim()) throw new Error("Empty Discord draft");
  const claim = await supabase.from("cot_analysis_digest")
    .update({discord_response:{state:"sending",started:new Date().toISOString()}})
    .eq("id",row.id).eq("status","completed").eq("input_hash",row.input_hash)
    .eq("updated_at",row.updated_at)
    .is("posted_to_discord_at",null).is("discord_response",null)
    .select("id").maybeSingle();
  if (claim.error || !claim.data) throw new Error("Delivery already claimed or changed");
  const destination = new URL(webhookUrl);
  destination.searchParams.set("wait","true");
  const responses: Array<{ ok: boolean; status: number }> = [];

  for (const content of parts) {
    const res = await fetch(destination, {
      signal: AbortSignal.timeout(15000),
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, allowed_mentions: {parse: []} }),
    });

    responses.push({ ok: res.ok, status: res.status });

    if (!res.ok) {
      throw new Error(`Discord webhook failed with status ${res.status}`);
    }
  }

  const { data, error } = await supabase
    .from("cot_analysis_digest")
    .update({
      posted_to_discord_at: new Date().toISOString(),
      discord_response: { parts: responses },
    })
    .eq("id", row.id)
    .select("*")
    .single();

  if (error) throw error;
  return data as DigestRow;
}


