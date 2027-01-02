import { loadBars } from "@/lib/market-research/feeds";
import { dashboardRisk } from "@/lib/market-research/dashboard";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const series = await loadBars(false);
    return Response.json(dashboardRisk(series, Date.now()), {
      headers: {"Cache-Control":"public, s-maxage=60, stale-while-revalidate=30"},
    });
  } catch {
    return Response.json({ok:false,error:"Risk data is temporarily unavailable."},{status:503});
  }
}
