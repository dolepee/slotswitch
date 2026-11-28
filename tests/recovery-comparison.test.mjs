import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { coordinatorMatches } from "../src/recoveryComparison.ts";
import { findRecoveryPlan } from "../src/recovery.ts";

const fixture = JSON.parse(readFileSync(new URL("../public/recovery-example.json", import.meta.url), "utf8"));

test("the full-roster comparison gives a coordinator the same eight moves under the same availability", () => {
  const { roster, preferences, snapshot } = fixture;
  assert.equal(coordinatorMatches(roster, preferences), 8);
  assert.equal(findRecoveryPlan(roster, preferences, { chainTime: snapshot.time }).pairOnly.rescued, 4);

  const changed = preferences.map(entry => entry.slotId === fixture.focusSlot ?
    { ...entry, acceptableSlotIds: [] } : entry);
  assert.equal(coordinatorMatches(roster, changed), 5);
});

test("unrestricted assignment can use a cycle longer than the signed planner supports", () => {
  const roster = fixture.roster.slice(0, 5);
  const preferences = roster.map((slot, index) => ({
    slotId: slot.id, slotRevision: slot.revision, holder: slot.holder, kind: "needs-move",
    acceptableSlotIds: [roster[(index + 1) % roster.length].id],
  }));
  assert.equal(coordinatorMatches(roster, preferences), 5);
  assert.equal(findRecoveryPlan(roster, preferences, { chainTime: fixture.snapshot.time, maxCycleSize: 4 }).optimal.rescued, 0);
});
