// app/api/economy/route.ts

import { NextRequest, NextResponse } from "next/server";
import { blsCpi } from "@/lib/economy/us-cpi";
import { COUNTRY_SETS } from "@/lib/economy/series";
import { fetchFredSeries, fredPublication } from "@/lib/economy/fred";
import { transformSeries } from "@/lib/economy/transforms";
import { getUkCalendarSeries } from "@/lib/economy/uk/calendar";
import { getAuCalendarSeries } from "@/lib/economy/au/calendar";
import { getEuCalendarSeries } from "@/lib/economy/eu/calendar";
import { getJpCalendarSeries } from "@/lib/economy/jp/calendar";
import { getCaCalendarSeries } from "@/lib/economy/ca/calendar";
import { getChCalendarSeries } from "@/lib/economy/ch/calendar";
import { getNzCalendarSeries } from "@/lib/economy/nz/calendar";
import type { EconomySeriesOut } from "@/lib/economy/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type TransformParam = Parameters<typeof transformSeries>[1];

type Def = {
  slug?: string;
  id: string;
  label: string;
  units?: "level" | "pct";
  decimals?: number;
  transform?: TransformParam;
};

const loaders:Record<string,typeof getUkCalendarSeries>={
  gb:getUkCalendarSeries,uk:getUkCalendarSeries,eu:getEuCalendarSeries,ca:getCaCalendarSeries,
  au:getAuCalendarSeries,nz:getNzCalendarSeries,jp:getJpCalendarSeries,ch:getChCalendarSeries
};

export async function GET(req: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(req.url);
  const country = (searchParams.get("country") || "us").toLowerCase();
  const setName = searchParams.get("set") || "core";
  const start = searchParams.get("start") || "1990-01-01";
  const end = searchParams.get("end") || new Date().toISOString().slice(0, 10);

  if(Object.hasOwn(loaders,country)){
    try{
      const {series,errors}=await loaders[country]({start,end,setName});
      const failed=!series.length&&errors.length>0;
      return NextResponse.json({series,errors,meta:{country,set:setName,start,end,source:"official + COT"}},
        {status:failed?502:200});
    }catch(e){
      const invalid=e instanceof Error&&e.message==="Unknown indicator set";
      return NextResponse.json({error:invalid?"Unknown indicator set":"Economic data unavailable"},{status:invalid?400:502});
    }
  }

  const sets = COUNTRY_SETS[country as keyof typeof COUNTRY_SETS];
  if (!sets) {
    return NextResponse.json({ error: `Unknown country: ${country}` }, { status: 400 });
  }

  const defs = sets[setName as keyof typeof sets] as unknown as Def[] | undefined;
  if (!defs) {
    return NextResponse.json({ error: `Unknown set: ${setName}` }, { status: 400 });
  }

  const apiKey = process.env.FRED_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "Missing FRED_API_KEY" }, { status: 500 });
  }

  const usCore=country==="us"&&setName==="core";
  const bulletin=usCore?blsCpi():Promise.resolve([]);
  const publications=new Map<string,ReturnType<typeof fredPublication>>();
  const results = await Promise.allSettled(
    defs.map(async (def): Promise<EconomySeriesOut> => {

      // A missing CPI observation must not turn a two-month move into a monthly change.
      const exactCpi = country==="us" && ["CPIAUCSL","CPIAUCNS","CPILFESL","CPILFENS"].includes(def.id);
      const key=def.slug??"";
      const print=exactCpi&&usCore?(await bulletin).find(p=>
        p.released<=end&&p.period+"-01">=start&&Number.isFinite(p.values[key])):undefined;
      const raw=await fetchFredSeries(def.id,start,end,apiKey).catch(error=>{
        if(!print)throw error;
        return [];
      });
      const data = transformSeries(raw, def.transform, exactCpi);
      const lastMonth=data.at(-1)?.date.slice(0,7)??"";
      const official=print&&print.period>=lastMonth?print:undefined;
      if(official){
        const point={date:new Date(Date.UTC(Number(official.period.slice(0,4)),Number(official.period.slice(5)),0)).toISOString().slice(0,10),
          value:official.values[key],released:official.released};
        if(lastMonth===official.period)data.pop();
        data.push(point);
      }
      const latest = data[data.length - 1] ?? null;

      const frequency=["DFEDTARU","DGS2","DGS10","T5YIE"].includes(def.id)?"daily":
        ["ICSA","CCSA"].includes(def.id)?"weekly":
        ["GDPC1","ECIALLCIV","A191RL1Q225SBEA"].includes(def.id)?"quarterly":"monthly";
      const native=raw.at(-1);
      if(!official&&usCore&&latest&&native&&frequency!=="daily"&&
          native.date.slice(0,7)===latest.date.slice(0,7)){
        const key=def.id+"/"+native.date;
        const pending=publications.get(key)??fredPublication(def.id,native.date,apiKey).catch(()=>({}));
        publications.set(key,pending);
        Object.assign(latest,await pending);
      }
      const metadata=country==="us"&&setName==="core"?{
        frequency,provider:official?"BLS · "+(official.saved?"archived release":"official release")+(data.length>1?" · FRED history":""):
          "FRED · "+def.id+(exactCpi?" · calculated fallback":"")+(frequency==="daily"?"":" · ALFRED release history")
      }:{};
      return {
        ...metadata,
        id: def.slug ?? def.id,
        label: def.label,
        units: def.units ?? "level",
        decimals: usCore&&exactCpi?1:(def.decimals ?? 2),
        latest: latest?.value ?? null,
        latestDate: latest?.date ?? null,
        points: data,
      };
    })
  );

  const series: EconomySeriesOut[] = results.flatMap((r) =>
    r.status === "fulfilled" ? [r.value] : []
  );

  const errors = results.flatMap((r, idx) =>
    r.status === "rejected"
      ? [{ id: defs[idx].slug ?? defs[idx].id, error: String(r.reason) }]
      : []
  );

  if (series.length === 0) {
    return NextResponse.json(
      {
        error: "All series failed",
        errors,
        meta: { country, set: setName, start, end, source: "fred" },
      },
      { status: 502 }
    );
  }

  return NextResponse.json({
    series,
    errors,
    meta: { country, set: setName, start, end, source: "fred" },
  });
}
