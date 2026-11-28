import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { findRecoveryPlan } from "../src/recovery.ts";

const proof = JSON.parse(readFileSync(new URL("../public/hosted-recovery-proof.json", import.meta.url), "utf8"));

test("Clinic #10's replay recovers the same four appointments as its Onyx receipt", () => {
  const { replay, duringClinic } = proof;
  const { snapshot, roster, preferences, focusSlot } = replay;
  assert.equal(duringClinic.clinic, 10);
  assert.equal(snapshot.height, duringClinic.opened.height);
  assert.equal(snapshot.hash, duringClinic.opened.hash);
  assert.ok(snapshot.time < duringClinic.settledAt);
  assert.equal(roster.length, 12);
  assert.equal(new Set(roster.map(slot => slot.issuer)).size, 2);

  const options = { chainTime: snapshot.time, maxCycleSize: 4 };
  const { optimal, pairOnly, unresolved } = findRecoveryPlan(roster, preferences, options);
  assert.equal(optimal.rescued, 4);
  assert.equal(pairOnly.rescued, 0);
  assert.deepEqual(unresolved, []);
  assert.equal(optimal.cycles.length, 1);

  const { slots } = optimal.cycles[0];
  assert.deepEqual(slots, duringClinic.before);
  assert.deepEqual(slots.map((destination, index) => {
    const source = slots.at(index - 1);
    return {
      ...destination,
      holder: source.holder,
      alias: source.alias,
      revision: destination.revision + 1,
    };
  }), duringClinic.after);

  const rotatedIds = new Set(slots.map(slot => slot.id));
  const unaffected = roster.filter(slot => !rotatedIds.has(slot.id));
  assert.equal(unaffected.length, 8);
  const started = unaffected.find(slot => slot.alias === "Team 5");
  assert.ok(started?.active && started.start <= snapshot.time);

  assert.equal(roster.find(slot => slot.id === focusSlot)?.alias, "Team 1");
  const changed = preferences.map(preference => preference.slotId === focusSlot
    ? { ...preference, acceptableSlotIds: [] }
    : preference);
  const brokenRing = findRecoveryPlan(roster, changed, options);
  assert.equal(brokenRing.optimal.rescued, 0);
  assert.equal(brokenRing.pairOnly.rescued, 0);
  assert.equal(brokenRing.unresolved.length, 4);
});
