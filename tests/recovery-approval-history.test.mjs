import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CONSENT_REALM, RECOVERY_REALM, RELEASE_REALM } from "../src/chain.ts";
import { recordedRecoveryApprovals, recoveryApprovalHistory, recoveryProofPath } from "../src/recoveryApprovalHistory.ts";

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

test("links the hosted four-team run to its four approvals and exact settlement", () => {
  const hosted = JSON.parse(readFileSync(new URL("../public/hosted-recovery-proof.json", import.meta.url), "utf8"));
  const evidence = hosted.duringClinic;
  const receipt = {
    clinic: 10, proposal: 1, height: 1484011, time: 1795899604,
    before: evidence.before, after: evidence.after,
  };
  const proposal = {
    clinic: 10, id: 1, state: "settled",
    moves: receipt.before.map((gives, index) => ({
      holder: gives.holder, gives, receives: receipt.after[(index + 1) % receipt.after.length], approved: true,
    })),
  };
  const history = recoveryApprovalHistory(hosted, RECOVERY_REALM, proposal, receipt);
  assert.deepEqual(history.map(event => [event.actor, event.height]), [
    ["Team 1", 1483986], ["Team 2", 1483997], ["Team 3", 1484006], ["Team 4", 1484011],
  ]);
  assert.equal(history.at(-1).hash, "7339DC0A435B2C81186E97D26EDA9AED41BDE37972B9C9A4B0F0C587F732DCBB");
  assert.equal(recoveryApprovalHistory(hosted, RECOVERY_REALM, { ...proposal, clinic: 1 }, receipt), undefined);
});

test("uses the exact V5 realm, clinic, and proposal to select shared receipt and replay history", () => {
  // Reuse a known valid four-team rotation to test realm and identity gating
  // without importing the release's independently verified V5 proof file.
  const sample = JSON.parse(readFileSync(new URL("../public/hosted-recovery-proof.json", import.meta.url), "utf8"));
  const source = sample.duringClinic;
  sample.duringClinic = { ...source, clinic: 4, realm: CONSENT_REALM };
  const receipt = {
    clinic: 4, proposal: 1, height: source.height, time: source.settledAt,
    before: source.before, after: source.after,
  };
  const proposal = {
    clinic: 4, id: 1, state: "settled",
    moves: receipt.before.map((gives, index) => ({
      holder: gives.holder, gives, receives: receipt.after[(index + 1) % receipt.after.length], approved: true,
    })),
  };
  assert.equal(recoveryProofPath(CONSENT_REALM, 4, 1), "/hosted-recovery-v5-proof.json");
  assert.equal(recoveryProofPath(CONSENT_REALM, 3, 1), undefined);
  assert.equal(recoveryProofPath(CONSENT_REALM, 4, 2), undefined);
  assert.equal(recoveryProofPath(RECOVERY_REALM, 4, 1), undefined);
  assert.equal(recoveryProofPath(RECOVERY_REALM, 10, 1), "/hosted-recovery-proof.json");
  const history = recordedRecoveryApprovals(sample, CONSENT_REALM, 4, 1);
  assert.deepEqual(history.map(event => [event.actor, event.hash]), [
    [receipt.before[0].alias, source.opened.hash], [receipt.before[1].alias, source.middleApprovals[0].hash],
    [receipt.before[2].alias, source.middleApprovals[1].hash], [receipt.before[3].alias, source.hash],
  ]);
  assert.deepEqual(recoveryApprovalHistory(sample, CONSENT_REALM, proposal, receipt), history);
  assert.equal(recordedRecoveryApprovals(sample, RECOVERY_REALM, 4, 1), undefined);
  proposal.moves[0].approved = false;
  assert.equal(recoveryApprovalHistory(sample, CONSENT_REALM, proposal, receipt), undefined);
  const wrongHolder = structuredClone(sample);
  wrongHolder.duringClinic.middleApprovals[1].signer = source.before[0].holder;
  assert.equal(recordedRecoveryApprovals(wrongHolder, CONSENT_REALM, 4, 1), undefined);
  const changedBooking = structuredClone(sample);
  changedBooking.duringClinic.after[0].revision++;
  assert.equal(recordedRecoveryApprovals(changedBooking, CONSENT_REALM, 4, 1), undefined);
});
