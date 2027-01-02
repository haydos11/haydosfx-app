import {countrySeries} from "../country-series";
import {AU_CALENDAR_SETS} from "./definitions";

export function getAuCalendarSeries(params:{start:string;end?:string;setName?:string}){
  return countrySeries("AU",AU_CALENDAR_SETS,params);
}
