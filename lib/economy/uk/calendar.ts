import {countrySeries} from "../country-series";
import {UK_CALENDAR_SETS} from "./definitions";

export function getUkCalendarSeries(params:{start:string;end?:string;setName?:string}){
  return countrySeries("GB",UK_CALENDAR_SETS,params);
}
