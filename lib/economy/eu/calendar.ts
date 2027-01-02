import {countrySeries} from "../country-series";
import {EU_CALENDAR_SETS} from "./definitions";

export function getEuCalendarSeries(params:{start:string;end?:string;setName?:string}){
  return countrySeries("EU",EU_CALENDAR_SETS,params);
}
