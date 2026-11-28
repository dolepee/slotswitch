import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { RECOVERY_REALM, RELEASE_REALM } from "../src/chain.ts";
import { recoveryApprovalHistory } from "../src/recoveryApprovalHistory.ts";

const fixture = JSON.parse(readFileSync(new URL("../public/recovery-example.json", import.meta.url), "utf8"));
const evidence = fixture.duringClinic;
const receipt = {
  clinic: evidence.clinic, proposal: evidence.proposal, height: evidence.height, time: evidence.settledAt,
  before: evidence.before, after: evidence.after,
};
const proposal = {
  clinic: receipt.clinic, id: receipt.proposal, state: "settled",
  moves: receipt.before.map((gives, index) => ({
    holder: gives.holder, gives, receives: receipt.after[(index + 1) % receipt.after.length], approved: true,
  })),
};

test("lists the exact four approved transactions and the early refusal in order", () => {
  const history = recoveryApprovalHistory(fixture, RECOVERY_REALM, proposal, receipt);
  assert.deepEqual(history.map(event => [event.actor, event.height, event.hash, Boolean(event.rejected)]), [
    ["Team A", evidence.opened.height, evidence.opened.hash, false],
    ["Team B", evidence.earlyRefusal.height, evidence.earlyRefusal.hash, true],
    ["Team B", evidence.middleApprovals[0].height, evidence.middleApprovals[0].hash, false],
    ["Team C", evidence.middleApprovals[1].height, evidence.middleApprovals[1].hash, false],
    ["Team D", evidence.height, evidence.hash, false],
  ]);
});

test("the history only attaches to the same immutable receipt and completed proposal", () => {
  assert.equal(recoveryApprovalHistory(fixture, RELEASE_REALM, proposal, receipt), undefined);
  assert.equal(recoveryApprovalHistory(fixture, RECOVERY_REALM, { ...proposal, state: "open" }, receipt), undefined);
  assert.equal(recoveryApprovalHistory(fixture, RECOVERY_REALM, proposal, { ...receipt, height: receipt.height + 1 }), undefined);
  const changed = structuredClone(receipt);
  changed.after[0].alias = "Another team";
  assert.equal(recoveryApprovalHistory(fixture, RECOVERY_REALM, proposal, changed), undefined);
});

test("an incomplete or reordered proof leaves the receipt without the supplemental history", () => {
  const incomplete = structuredClone(fixture);
  delete incomplete.duringClinic.earlyRefusal;
  assert.equal(recoveryApprovalHistory(incomplete, RECOVERY_REALM, proposal, receipt), undefined);
  const reordered = structuredClone(fixture);
  reordered.duringClinic.middleApprovals.reverse();
  assert.equal(recoveryApprovalHistory(reordered, RECOVERY_REALM, proposal, receipt), undefined);
});
