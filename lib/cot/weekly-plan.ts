import type { TestSnapshotRow } from "./weekly-input";

export const currencies = ["AUD","CAD","CHF","EUR","GBP","JPY","NZD"];
export const contracts = ["6A","6C","6S","6E","6B","6J","6N"];

export function readyWeek(rows: TestSnapshotRow[], date: string, today: number) {
  const age = today - Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(age) || age < 0 || age >= 14*86400000) return false;
  return currencies.every((code, i) => {
    const matches = rows.filter(row => row.code === code);
    const r = matches[0];
    return matches.length === 1 && r.market_code === contracts[i] && r.group === "FX" &&
      r.date === date && !!r.periods?.report && r.periods.report.from===rows[0].periods?.report?.from && [r.netContracts, r.reportChange, r.usdDirectional,
        r.prevNet, r.prevUsdDirectional].every(Number.isFinite);
  });
}

export function missingCodes(rows: {asset_code:string; result_text:string|null}[]) {
  return currencies.filter(code => !rows.some(r => r.asset_code === code && r.result_text?.trim()));
}
