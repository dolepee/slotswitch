// Read-only verification of the V4 Clinic 10 story linked from the homepage.
// This verifies synthetic testnet evidence, not independent customer adoption.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  NETWORK, RECOVERY_REALM, findResult, readClinic, readProposal,
  readReceipt, readRoster, readTip, rpc,
} from "../src/chain.ts";
import { findRecoveryPlan } from "../src/recovery.ts";

const proof = JSON.parse(await readFile(new URL("../public/hosted-recovery-proof.json", import.meta.url), "utf8"));
assert.equal(proof.chain, NETWORK);
assert.equal(proof.synthetic, true);
const { duringClinic: recorded, replay } = proof;
const { clinic, proposal, realm, opened, middleApprovals, finalSigner } = recorded;
assert.equal(realm, RECOVERY_REALM);
assert.deepEqual([clinic, proposal], [10, 1]);
assert.deepEqual(replay.snapshot, { ...opened, time: replay.snapshot.time });
assert.equal(replay.roster.length, 12);
assert.equal(new Set(replay.roster.map(slot => slot.id)).size, 12);

await readTip();
const [details, exact, receipt, roster, { block }] = await Promise.all([
  readClinic(clinic, realm), readProposal(clinic, proposal, realm),
  readReceipt(clinic, proposal, realm), readRoster(clinic, realm),
  rpc("block", { height: opened.height }),
]);
assert.equal(block.header.chain_id, NETWORK);
assert.equal(Number(block.header.height), replay.snapshot.height);
assert.equal(Math.floor(Date.parse(block.header.time) / 1000), replay.snapshot.time);
assert.equal(details.accepted, true);
assert.equal(details.issuers.length, 2);
assert.equal(details.teams.length, 12);
assert.equal(exact.state, "settled");
assert.equal(exact.moves.length, 4);
assert.ok(exact.moves.every(move => move.approved));
assert.deepEqual([receipt.clinic, receipt.proposal, receipt.height, receipt.time],
  [clinic, proposal, recorded.height, recorded.settledAt]);
assert.ok(details.start <= replay.snapshot.time && replay.snapshot.time <= receipt.time && receipt.time < details.cutoff);
assert.deepEqual(receipt.before, recorded.before);
assert.deepEqual(receipt.after, recorded.after);
assert.deepEqual(exact.moves.map(move => move.gives), receipt.before);
assert.ok(receipt.before.every(slot => slot.start > receipt.time));

const plan = findRecoveryPlan(replay.roster, replay.preferences,
  { chainTime: replay.snapshot.time, maxCycleSize: 4 });
assert.deepEqual([plan.pairOnly.rescued, plan.optimal.rescued, plan.unresolved.length], [0, 4, 0]);
assert.equal(plan.optimal.cycles.length, 1);
assert.deepEqual(plan.optimal.cycles[0].slots, receipt.before);

const affected = new Set(receipt.before.map(slot => slot.id));
const untouched = replay.roster.filter(slot => !affected.has(slot.id));
assert.equal(untouched.length, 8);
assert.ok(untouched.every(slot => slot.revision === 1));
const expected = new Map(replay.roster.map(slot => [slot.id, slot]));
for (const [index, slot] of receipt.before.entries()) {
  const incoming = receipt.before.at(index - 1);
  const after = { ...slot, holder: incoming.holder, alias: incoming.alias, revision: slot.revision + 1 };
  assert.deepEqual(receipt.after[index], after);
  expected.set(slot.id, after);
}
assert.deepEqual(roster, [...expected.values()].sort((left, right) => left.id - right.id));
for (const slot of replay.roster) {
  assert.ok(details.issuers.includes(slot.issuer));
  assert.equal(details.teams.find(team => team.address === slot.holder)?.alias, slot.alias);
}

async function verifyCall(ref, account, method, args) {
  assert.ok(Number.isSafeInteger(ref.height) && ref.height > 0);
  assert.match(ref.hash, /^[0-9A-F]{64}$/);
  const pending = { candidate: ref.hash, account, method, args: args.map(String), realm,
    action: method, start: ref.height, locatedHeight: ref.height };
  let checked = await findResult(pending);
  if (checked.unavailable) checked = await findResult(pending);
  assert.ok(!checked.mismatch, `${method} differs from the expected signer or call.`);
  assert.ok(checked.result, `${method} in block ${ref.height} could not be verified.`);
  assert.deepEqual(checked.result.ref, { height: ref.height, hash: ref.hash });
  assert.equal(checked.result.error, undefined);
  return checked.result;
}

const cycleArguments = [clinic, ...receipt.before.map(slot => slot.id),
  ...receipt.before.map(slot => slot.revision), exact.expiry];
assert.equal((await verifyCall(opened, receipt.before[0].holder, "ProposeCycle", cycleArguments)).returnID, proposal);
assert.equal(middleApprovals.length, 2);
const signingAccounts = [receipt.before[0].holder, ...middleApprovals.map(item => item.signer), finalSigner];
assert.equal(new Set(signingAccounts).size, 4);
assert.deepEqual(new Set(signingAccounts), new Set(receipt.before.map(slot => slot.holder)));
let previousHeight = opened.height;
for (const approval of middleApprovals) {
  assert.ok(approval.height > previousHeight && approval.height < recorded.height);
  await verifyCall(approval, approval.signer, "Approve", [clinic, proposal, true]);
  previousHeight = approval.height;
}
await verifyCall(recorded, finalSigner, "ApproveAndSettle", [clinic, proposal]);

console.log("Clinic 10 verified against Onyx: four exact signed calls, zero pair matches, four recovered bookings, " +
  "eight unchanged recorded bookings, and the matching V4 settlement receipt.");
console.log("Scope: synthetic testnet appointments. Availability is supplied rehearsal input. " +
  "Unchanged bookings are compared with the recorded baseline and current revision-one state; " +
  "this check does not claim a historical VM snapshot or independent users.");
