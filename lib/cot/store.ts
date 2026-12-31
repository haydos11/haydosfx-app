import "server-only";
import { headers } from "next/headers";
import { createClient } from "@supabase/supabase-js";

const origin = "https://youikptukienmrlvbhee.supabase.co";
const tables = new Set(["cot_analysis_cache","cot_analysis_digest"]);

// Internal only. The Edge Function independently verifies the production identity.
// No caller-controlled URLs, cookies or inbound auth headers are forwarded.
const cotFetch: typeof fetch = async (input, init) => {
  const req = new Request(input,init);
  const url = new URL(req.url);
  const table = url.pathname.split("/").pop() ?? "";
  if (url.origin !== origin || !tables.has(table) || url.pathname !== "/rest/v1/"+table)
    throw new Error("Unexpected COT storage destination");
  const identity = (await headers()).get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN;
  if (!identity) throw new Error("COT production identity unavailable");
  const prefer = req.headers.get("prefer") || "";
  const body = req.method==="GET" ? undefined : await req.json();
  return fetch(origin+"/functions/v1/cot-production-store",{
    method:"POST", cache:"no-store", redirect:"error",signal:req.signal,
    headers:{"content-type":"application/json",apikey:req.headers.get("apikey") || "",
      authorization:req.headers.get("authorization") || ""},
    body:JSON.stringify({identity,table,method:req.method,search:url.search,body,
      single:req.headers.get("accept")==="application/vnd.pgrst.object+json",
      returnRows:prefer.includes("return=representation"),
      merge:prefer.includes("resolution=merge-duplicates")})
  });
};

export function getCotStore() {
  const key = process.env.DATA_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("COT gateway key missing");
  return createClient(origin,key,{global:{fetch:cotFetch},
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
}
