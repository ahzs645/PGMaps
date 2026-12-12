import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ZenEngine } from "@gorules/zen-engine";
import { Engine } from "json-rules-engine";
import { buildZenFacts, screenOminecaCutblock } from "../src/screen.mjs";

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url),"utf8"));
const zen = new ZenEngine().createDecision(Buffer.from(
  JSON.stringify(read("../adapters/zen/fppr-s64.jdm.json"))));
const jre = new Engine([read("../adapters/json-rules-engine/fppr-s64.json")]);
const base = { legalAsOf:"2026-11-17", forestRegion:"Omineca",
  isAgreementHolder:true, isMinorTenure:false };

async function compareAreas(areas) {
  for (const area of areas) {
    const request={...base,netAreaToBeReforestedHa:area};
    const facts=buildZenFacts(request);
    const expected=screenOminecaCutblock(request);
    const zenResponse=await zen.evaluate(facts);
    assert.equal(zenResponse.result.status,expected.status,
      "ZEN and canonical diverged for area="+area);
    const jreResponse=await jre.run(facts);
    assert.equal(jreResponse.events.some(e=>e.type==="review_required"),
      expected.status==="review_required","JRE trigger mismatch area="+area);
  }
}

test("both engines match the size trigger at the boundary and with area withheld", async () => {
  // The event-only engine cannot distinguish an unknown case from one under the limit.
  await compareAreas([null,0,59.99,60,60.01,78,200]);
});

// Fixed-date adapter comparison only. backtest-results.mts handles historical release selection.
const sample = process.env.PGMAPS_RESULTS_SAMPLE;
if (sample) {
  const areas = JSON.parse(readFileSync(sample,"utf8")).map(row => row.candidateHa);
  test(`both engines replay ${areas.length} RESULTS rows at the fixture date`, async () => {
    assert.ok(areas.length > 0 && areas.every(x => x === null || (Number.isFinite(x) && x > 0)));
    await compareAreas(areas);
  });
}
