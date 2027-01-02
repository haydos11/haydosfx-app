import {inflateRawSync} from "node:zlib";

// BIS wide files contain one deflated CSV. Decode in memory without extracting paths.
function unpack(buffer:Buffer){
  const eocd=buffer.lastIndexOf(Buffer.from([80,75,5,6]));
  if(eocd<0||buffer.readUInt16LE(eocd+10)!==1)throw new Error("Unexpected BIS archive");
  const directory=buffer.readUInt32LE(eocd+16);
  const start=buffer.readUInt32LE(directory+42);
  const size=buffer.readUInt32LE(directory+20);
  const offset=start+30+buffer.readUInt16LE(start+26)+buffer.readUInt16LE(start+28);
  if(buffer.readUInt32LE(start)!==0x04034b50||buffer.readUInt16LE(start+8)!==8)throw new Error("Unexpected BIS compression");
  const csv=inflateRawSync(buffer.subarray(offset,offset+size),{maxOutputLength:30*1024*1024});
  if(csv.length!==buffer.readUInt32LE(directory+24))throw new Error("Truncated BIS file");
  return csv.toString("utf8");
}
export function csvLine(line:string){
  const fields:string[]=[];
  let value="",quoted=false;
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(c==='"'){
      if(quoted&&line[i+1]==='"'){value+='"';i++;}
      else quoted=!quoted;
    }else if(c===","&&!quoted){fields.push(value.trim());value="";}
    else value+=c;
  }
  fields.push(value.trim());
  return fields;
}
export async function bisValues(topic:"CBPOL"|"LONG_CPI",country:string,index=false){
  const url="https://data.bis.org/static/bulk/WS_"+topic+"_csv_col.zip";
  const response=await fetch(url,{next:{revalidate:14400},signal:AbortSignal.timeout(22000)});
  if(!response.ok)throw new Error("BIS "+response.status);
  const lines=unpack(Buffer.from(await response.arrayBuffer())).replace(/^\uFEFF/,"").trimEnd().split(/\r?\n/);
  const header=csvLine(lines[0]);
  const price=topic==="LONG_CPI";
  const series=lines.slice(1).find(l=>{
    const head=csvLine(l.slice(0,120));
    return head[0]===(price?"M":"D")&&head[2]===country.toUpperCase()&&(!price||head[4]===(index?"628":"771"));
  });
  if(!series)throw new Error("Missing BIS observations");
  const row=csvLine(series);
  if(row.length!==header.length)throw new Error("Unexpected BIS columns");
  return header.flatMap((period,i)=>{
    if(!row[i]||!Number.isFinite(Number(row[i])))return [];
    if(price?!/^\d{4}-\d\d$/.test(period):!/^\d{4}-\d\d-\d\d$/.test(period))return [];
    if(period<"2014-01")return [];
    if(price&&country==="nz"&&!/-(03|06|09|12)$/.test(period))return [];
    const date=price?period+"-01":period;
    return date<=new Date().toISOString().slice(0,10)?[{date,value:Number(row[i])}]:[];
  });
}
