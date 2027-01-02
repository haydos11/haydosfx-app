import {inflateRawSync} from "node:zlib";

// Read just the two XML members needed for Stats NZ's quarterly GDP release.
export function xml(zip:Buffer,name:string){
  const end=zip.lastIndexOf(Buffer.from([80,75,5,6]));
  if(end<0)throw Error("Missing directory");
  let pos=zip.readUInt32LE(end+16);
  while(pos<end&&zip.readUInt32LE(pos)===0x02014b50){
    const length=zip.readUInt16LE(pos+28);
    if(zip.toString("utf8",pos+46,pos+46+length)===name){
      const offset=zip.readUInt32LE(pos+42);
      const data=offset+30+zip.readUInt16LE(offset+26)+zip.readUInt16LE(offset+28);
      const payload=zip.subarray(data,data+zip.readUInt32LE(pos+20));
      const decoded=zip.readUInt16LE(pos+10)===8?inflateRawSync(payload,{maxOutputLength:5_000_000}):payload;
      if(decoded.length!==zip.readUInt32LE(pos+24))throw Error("Incomplete worksheet");
      return decoded.toString();
    }
    pos+=46+length+zip.readUInt16LE(pos+30)+zip.readUInt16LE(pos+32);
  }
  throw Error("Unknown workbook structure");
}

export function parseRelease(zip:Buffer){
  const strings=[...xml(zip,"xl/sharedStrings.xml").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)]
    .map(m=>m[1].replace(/<[^>]+>/g,"").trim());
  const sheet=xml(zip,"xl/worksheets/sheet8.xml");
  const rows=new Map<string,Record<string,string>>();
  for(const match of sheet.matchAll(/<c\b([^>]*?)(?<!\/)>([\s\S]*?)<\/c>/g)){
    const cell=/\br="([A-Z]+)(\d+)"/.exec(match[1]);
    const value=/<v>([^<]+)<\/v>/.exec(match[2])?.[1];
    if(!cell||!value)continue;
    const row=rows.get(cell[2])??{};
    row[cell[1]]=match[1].includes('t="s"')?strings[Number(value)]:value;
    rows.set(cell[2],row);
  }
  const levels=[...rows.values()].find(r=>r.D==="SG02RSC00B15");
  if(!levels||!rows.get("4")?.A?.includes("Seasonally adjusted chain-volume"))return [];
  const months:Record<string,string>={Mar:"01",Jun:"04",Sep:"07",Dec:"10"};
  return Object.entries(rows.get("7")??{}).flatMap(([col,heading])=>{
    const [m,y]=heading.split(" ");
    const value=Number(levels[col]);
    if(!months[m]||!/^20\d\d$/.test(y)||!(value>0))return [];
    return [{date:y+"-"+months[m]+"-01",value}];
  }).sort((a,b)=>a.date.localeCompare(b.date));
}

export async function nzRelease(){
  const now=new Date();
  for(let lag=1;lag<=2;lag++){
    const q=new Date(Date.UTC(now.getUTCFullYear(),(Math.floor(now.getUTCMonth()/3)-lag)*3,1));
    const month=["March","June","September","December"][q.getUTCMonth()/3];
    const name="Gross-domestic-product-"+month+"-"+q.getUTCFullYear()+"-quarter";
    const url="https://www.stats.govt.nz/assets/Uploads/Gross-domestic-product/"+name+"/Download-data/"+name.toLowerCase()+".xlsx";
    const r=await fetch(url,{next:{revalidate:14400},signal:AbortSignal.timeout(9000)});
    if(!r.ok)continue;
    const points=parseRelease(Buffer.from(await r.arrayBuffer()));
    if(points.at(-1)?.date===q.toISOString().slice(0,10))return points;
  }
  return [];
}
