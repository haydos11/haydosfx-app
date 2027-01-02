import { lab } from "./intraday";

export function dashboardRisk(series: Parameters<typeof lab>[0], now: number) {
  const cutoff = now - 96 * 3600000;
  const times = [...new Set(series.flatMap(s => s.bars.map(b => b.ms)
    .filter(t => t <= now && t >= cutoff)))].sort((a,b) => b-a);
  for (const t of times) {
    const {snapshot, prices} = lab(series,t);
    if (!snapshot || !prices) continue;
    const rows = prices.flatMap(p => {
      const component = snapshot.components[p.asset_code];
      if (!component) return [];
      return [{
        code:p.asset_code, direction:component.direction,
        position:Math.max(0,Math.min(100,50+component.score*18)),
        latest:p.prev_15m_change_pct, hour:p.hour_change_pct,
        london:p.london_change_pct, session:p.session_change_pct
      }];
    }).sort((a,b)=>b.position-a.position);
    return {
      ok:true as const, ts:snapshot.ts, fallback:t !== times[0],
      regime:snapshot.regime, score:Math.round(50+snapshot.score*18),
      coverage:Math.round(100*snapshot.confidence),
      breadth:Math.round(100*snapshot.breadth),
      change:snapshot.previous_score_change == null ? null : snapshot.previous_score_change*18,
      summary:snapshot.summary_text, rows,
      context:prices.filter(p=>!snapshot.components[p.asset_code] && p.hour_change_pct!=null)
        .map(p=>({code:p.asset_code,hour:p.hour_change_pct})),
    };
  }
  return {ok:false as const,error:"No comparable hour in the past four days. At least three instruments across two groups and half the model weight are required."};
}
