import {calendarCard,officialCard,readOfficial} from "../official-read";
// lib/economy/eu/calendar.ts

import type { EconomyError, EconomySeriesOut } from "@/lib/economy/types";
import {
  buildSeriesFromMatchedRows,
  fetchCalendarRowsForCountry,
  loadMultiplierMap,
} from "@/lib/economy/calendar/shared";
import { matchRowsToIndicator } from "@/lib/economy/uk/mapper";
import { EU_CALENDAR_SETS } from "./definitions";

export async function getEuCalendarSeries(params: {
  start: string;
  end?: string;
  setName?: string;
}): Promise<{
  series: EconomySeriesOut[];
  errors: EconomyError[];
}> {
  const { start, setName = "core" } = params;
  const defs = EU_CALENDAR_SETS[setName];

  if (!defs) {
    throw new Error(`Unknown EU set: ${setName}`);
  }

  const end=params.end??new Date().toISOString().slice(0,10);
  const series: EconomySeriesOut[] = [];
  const errors: EconomyError[] = [];
  const saved=await readOfficial(defs.map(d=>d.slug),start,end).catch(()=>{
    errors.push({id:"official",error:"Official history unavailable"});
    return null;
  });
  const fallback=defs.some(d=>!saved?.has(d.slug))
    ? await Promise.all([loadMultiplierMap(),fetchCalendarRowsForCountry(start,"EU")]).catch(()=>{
        errors.push({id:"calendar",error:"Calendar unavailable"});
        return null;
      })
    : null;
  for(const def of defs){
    try{
      const row=saved?.get(def.slug);
      if(row){
        const card=officialCard(row,def);
        if(card)series.push(card);
        continue;
      }
      if(!fallback)continue;
      const matched=matchRowsToIndicator(fallback[1],def);
      const raw=buildSeriesFromMatchedRows(matched,def,fallback[0]);
      const card=raw&&calendarCard(raw,end);
      if(card)series.push(card);
    }catch{
      errors.push({id:def.slug,error:"Unable to build series"});
    }
  }
  return {series,errors};
}
