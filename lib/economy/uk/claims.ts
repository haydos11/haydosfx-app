import {xml} from "../nz/latest";
export async function claimantLevels(){
  const host="https://www.ons.gov.uk";
  const path="/employmentandlabourmarket/peoplenotinwork/outofworkbenefits/datasets/claimantcountcla01";
  const page=await fetch(host+path,{signal:AbortSignal.timeout(9000),next:{revalidate:14400}});
  const file=(await page.text()).match(/current\/cla01[a-z]{3}20\d\d\.xlsx/i)?.[0];
  if(!file)throw Error("Missing CLA01");
  const res=await fetch(host+"/file?uri="+path+"/"+file,{signal:AbortSignal.timeout(12000),next:{revalidate:14400}});
  if(!res.ok)throw Error("Missing ONS download");
  const zip=Buffer.from(await res.arrayBuffer());
  const strings=[...xml(zip,"xl/sharedStrings.xml").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)]
    .map(m=>m[1].replace(/<[^>]+>/g,"").trim());
  const sheet=xml(zip,"xl/worksheets/sheet4.xml");
  const rows=new Map<string,Record<string,string>>();
  for(const match of sheet.matchAll(/<c\b([^>]*?)(?<!\/)>([\s\S]*?)<\/c>/g)){
    const cell=/\br="([A-Z]+)(\d+)"/.exec(match[1]);
    const value=/<v>([^<]+)<\/v>/.exec(match[2])?.[1];
    if(!cell||!value)continue;
    const row=rows.get(cell[2])??{};
    row[cell[1]]=match[1].includes('t="s"')?strings[Number(value)]:value;
    rows.set(cell[2],row);
  }
  if(rows.get("6")?.B!=="BCJD"||!rows.get("5")?.B?.includes("seasonally adjusted")||!rows.get("5")?.B?.includes("thousands"))throw Error("CLA01 column changed");
  const stamp=strings.find(s=>s.startsWith("This spreadsheet was published on "))?.replace("This spreadsheet was published on ","");
  const released=stamp?new Date(stamp+" UTC").toISOString().slice(0,10):undefined;
  const points=[...rows.values()].flatMap(r=>{
    const m=/^([A-Za-z]+) (20\d\d)\b/.exec(r.A??"");
    if(!m||Number(m[2])<2014||!Number.isFinite(Number(r.B)))return [];
    return [{date:new Date(m[1]+" 1, "+m[2]+" UTC").toISOString().slice(0,10),value:Number(r.B)}];
  });
  return {points,released};
}
