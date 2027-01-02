import {countrySeries} from "../country-series";
import {JP_CALENDAR_SETS} from "./definitions";

export function getJpCalendarSeries(params:{start:string;end?:string;setName?:string}){
  return countrySeries("JP",JP_CALENDAR_SETS,params);
}
