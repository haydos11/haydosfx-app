import assert from "node:assert/strict";
import {describe} from "../lib/economy/releases.ts";
function test(id,date,frequency="monthly",now="2027-01-02",point={}){
  return describe({id,latestDate:date,frequency,points:[{date,...point}]},Date.parse(now));
}
const uk=test("uk-cpi-yoy","2026-11-01");
assert.equal(uk.title,"Released 16 Dec 2026");
assert.equal(uk.detail,"For November 2026");
assert.equal(uk.next,"Next release 20 Jan 2027");
assert.equal(uk.warning,"");
assert(test("uk-cpi-yoy","2026-11-01","monthly","2027-01-21").warning);
assert.equal(test("nz-cpi-yoy","2026-09-01","quarterly").detail,"For Q3 2026");
assert.equal(test("jp-tokyo-cpi-yoy","2026-12-01").title,"Released 25 Dec 2026");
assert.equal(test("jp-cpi-yoy","2026-12-01","monthly","2027-01-23",{firstSeen:"2027-01-23"}).title,"First seen 23 Jan 2027");
assert.equal(test("ca-cpi-mom","2026-10-01").title,"Release date unconfirmed");
assert.equal(test("au-monthly-household-spending-mom","2026-10-01").title,"Released 30 Nov 2026");
assert.equal(test("uk-unemployment-rate","2026-09-01").detail,"For Aug 2026 – Oct 2026");
assert.equal(test("ch-cpi-mom","2026-11-01","monthly","2027-01-05").warning,"");
assert(test("jp-retail-sales-yoy","2026-09-01").warning);
