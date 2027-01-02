import {countrySeries} from "../country-series";
import {NZ_CALENDAR_SETS} from "./definitions";

export function getNzCalendarSeries(params:{start:string;end?:string;setName?:string}){
  return countrySeries("NZ",NZ_CALENDAR_SETS,params);
}
