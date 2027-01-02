import {PolicyNote} from "./MacroPanel";
const providers:Record<string,[string,string]>={
  us:["ISM manufacturing and services reports","https://www.ismworld.org/supply-management-news-and-reports/reports/ism-pmi-reports/"],
  nz:["BNZ – BusinessNZ manufacturing PMI","https://businessnz.org.nz/pmi"],
  ch:["procure.ch industry and services PMI","https://www.procure.ch/verband/service/pmi-industriedienstleistung"]
};
export function SurveySources({country}:{country:string}){
  const [name,url]=providers[country]??["S&P Global PMI releases","https://www.pmi.spglobal.com/"];
  return <><PolicyNote country={country}/><aside className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.025] px-4 py-3 text-sm">
    <div>
      <div className="font-medium text-slate-100">Purchasing managers’ index (PMI)</div>
      <p className="mt-1 text-xs text-slate-400">Read the latest PMI at the publisher. Survey indicators on this page use their own scales.</p>
    </div>
    <a className="text-violet-300 underline underline-offset-4 hover:text-violet-200" href={url} rel="noopener noreferrer" target="_blank">{name} ↗</a>
  </aside></>;
}
