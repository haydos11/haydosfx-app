import {countrySeries} from "../country-series";
import {CH_CALENDAR_SETS} from "./definitions";

export function getChCalendarSeries(params:{start:string;end?:string;setName?:string}){
  return countrySeries("CH",CH_CALENDAR_SETS,params);
}
