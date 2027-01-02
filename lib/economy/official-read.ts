import {supabaseAdmin} from "@/lib/db/supabase-admin";
import type {CalendarIndicatorDef,EconomySeriesOut,Point} from "./types";

type Saved={id:string;provider:string;frequency:string;refreshed_at:string;points:Point[]};
export async function readOfficial(ids:string[],start:string,end:string){
  const {data,error}=await supabaseAdmin.from("economy_official_series")
    .select("id,provider,frequency,refreshed_at,points").in("id",ids);
  if(error)throw new Error("Official history unavailable");
  return new Map(((data??[]) as Saved[]).map(row=>[row.id,{
    ...row,points:row.points.filter(p=>p.date>=start&&p.date<=end)
  }]));
}

export function officialCard(row:Saved,def:CalendarIndicatorDef){
  const last=row.points.at(-1);
  if(!last)return null;
  const labels:Record<string,string>={
    "au-trade-balance":"Goods balance (AUD, SA)","jp-trade-balance":"Goods balance (JPY, SA)",
    "nz-trade-balance":"Goods balance (NZD, NSA)","ch-trade-balance":"Goods balance (CHF, SA)",
    "ch-unemployment-rate":"Unemployment (ILO, quarterly SA)",
    "au-trimmed-mean-cpi-yoy":"Trimmed mean CPI (quarterly YoY)",
    "nz-gdp-qoq":"Real GDP (expenditure, QoQ)",
    "ch-retail-sales-yoy":"Retail volume (YoY, SA)","jp-retail-sales-yoy":"Retail volume (YoY, SA)",
    "uk-gdp-mom":"Monthly output (GVA MoM)",
    "eu-cpi-mom":"HICP (MoM)","eu-core-cpi-mom":"Core HICP (MoM)",
    "ca-core-cpi-mom":"Core CPI (CPIX MoM)","eu-cpi-yoy":"HICP (YoY)","eu-core-cpi-yoy":"Core HICP (YoY)",
    "ca-housing-starts":"Housing starts (SAAR)",
    "ca-core-cpi-yoy":"Core CPI (CPIX YoY)"
  };
  return {id:def.slug,label:labels[def.slug]??def.label,units:def.units,decimals:def.decimals,
    latest:last.value,latestDate:last.date,points:row.points,provider:row.provider,
    frequency:row.frequency,refreshedAt:row.refreshed_at};
}

export function calendarCard(s:EconomySeriesOut,end:string){
  const points=s.points.filter(p=>p.date<=end&&p.value> -9e12);
  const last=points.at(-1);
  if(!last)return null;
  return {...s,points,latest:last.value,latestDate:last.date,provider:"MT5 calendar",frequency:"release"};
}
