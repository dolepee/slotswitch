import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { nextAvailabilityQuestion } from "../src/recoveryQuestion.ts";

const { replay:r } = JSON.parse(readFileSync(new URL("../public/hosted-recovery-v5-proof.json", import.meta.url)));
const ring = r.preferences;
const options = {chainTime:r.snapshot.time,cutoff:r.snapshot.time+100,maxCycleSize:4,fresh:true,canMove:()=>true};
const missing = ring.filter(a=>a.slotId!==r.focusSlot);

test("Clinic 4 suggests just the unanswered team and only counts existing requests", () => {
  const frozen = Object.freeze(missing.map(a=>Object.freeze({...a,acceptableSlotIds:Object.freeze([...a.acceptableSlotIds])})));
  const result = nextAvailabilityQuestion(r.roster,frozen,options);
  assert.deepEqual([result.team.id,result.time.id,result.current,result.possible],[1,7,0,3]);
  assert.deepEqual(frozen,missing);
});
test("one question can recover two recorded requests even if two teams have not answered", () => {
  const result = nextAvailabilityQuestion(r.roster,missing.filter(a=>a.slotId!==7),options);
  assert.deepEqual([result.team.id,result.time.id,result.possible],[1,2,2]);
});
test("a truly broken ring can require two answers and should stay unmatched", () => {
  const answers=ring.filter(a=>a.slotId!==1 && a.slotId!==7);
  const canMove=(from,to)=>ring.some(a=>a.slotId===from.id && a.acceptableSlotIds.includes(to.id));
  assert.equal(nextAvailabilityQuestion(r.roster,answers,{...options,canMove}),undefined);
});
test("do not repeat a declined or stale answer", () => {
  const original=ring.find(a=>a.slotId===r.focusSlot);
  for (const prior of [{...original,acceptableSlotIds:[]},{...original,slotRevision:0}])
    assert.equal(nextAvailabilityQuestion(r.roster,[...missing,prior],options),undefined);
});
test("do not invent a suggestion from stale or missing calendars or after the cutoff", () => {
  for(const override of [{fresh:false},{canMove:undefined},{cutoff:r.snapshot.time}])
    assert.equal(nextAvailabilityQuestion(r.roster,missing,{...options,...override}),undefined);
});
test("do not recommend a blocked edge or a protected participant", () => {
  for (const overrides of [{canMove:()=>false},{excludedSlotIds:[1]}])
    assert.equal(nextAvailabilityQuestion(r.roster,missing,{...options,...overrides}),undefined);
});
test("a different pair fixture recovers one known request with one answer", () => {
  const a = r.roster.find(s=>s.id===4), b = r.roster.find(s=>s.id===5);
  const answers=[{slotId:a.id,slotRevision:a.revision,holder:a.holder,kind:"needs-move",acceptableSlotIds:[b.id]}];
  const result=nextAvailabilityQuestion([a,b],answers,options);
  assert.deepEqual([result.team.id,result.time.id,result.current,result.possible],[b.id,a.id,0,1]);
});
test("leave an already complete plan alone", () => {
  assert.equal(nextAvailabilityQuestion(r.roster,ring,options),undefined);
});

test("if the sole full recovery conflicts, suppress partial alternatives", () => {
  const allowed = (from,to)=>from.id!==1 || to.id!==7;
  assert.equal(nextAvailabilityQuestion(r.roster,missing,{...options,canMove:allowed}),undefined);
});
