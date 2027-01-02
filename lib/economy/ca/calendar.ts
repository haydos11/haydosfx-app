import {countrySeries} from "../country-series";
import {CA_CALENDAR_SETS} from "./definitions";

export function getCaCalendarSeries(params:{start:string;end?:string;setName?:string}){
  return countrySeries("CA",CA_CALENDAR_SETS,params);
}
