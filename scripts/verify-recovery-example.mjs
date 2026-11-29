import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { CONSENT_REALM, NETWORK, REALM, RECOVERY_REALM, RELEASE_REALM, findResult, readBookingConfirmed, readClinic, readProposal, readReceipt, readRoster, readTip, rpc } from "../src/chain.ts";
import { findRecoveryPlan } from "../src/recovery.ts";
import { recoveryApprovalHistory } from "../src/recoveryApprovalHistory.ts";
import { readTransfer, readTransferReceipt } from "../src/transferChain.ts";

const fixture = JSON.parse(await readFile(new URL("../public/recovery-example.json", import.meta.url), "utf8"));
const { clinic, snapshot, roster, preferences, settlements, refusals, crossClinicSettlements = [], crossClinicRefusal } = fixture;
assert.equal(fixture.chain, NETWORK);
assert.equal(fixture.realm, REALM);
assert.equal(fixture.synthetic, true);
assert.equal(roster.length, 12);
assert.equal(snapshot.issues.length, roster.length);
assert.deepEqual(snapshot.issues.at(-1), { height: snapshot.height, hash: snapshot.hash });
await readTip();

async function verifiedTransaction(ref, account, action, intent, realm) {
  assert.ok(Number.isSafeInteger(ref.height) && ref.height > 0);
  assert.match(ref.hash, /^[0-9A-F]{64}$/);
  const pending = { ...intent, candidate: ref.hash, account, realm, action, start: ref.height, locatedHeight: ref.height };
  let checked = await findResult(pending);
  if (checked.unavailable) checked = await findResult(pending);
  assert.ok(!checked.mismatch, `${action} in block ${ref.height} differs from the expected calls.`);
  assert.ok(checked.result, `${action} in block ${ref.height} is unverified.`);
  assert.deepEqual(checked.result.ref, { height: ref.height, hash: ref.hash });
  return checked.result;
}

function verifiedCall(ref, account, method, args, realm = REALM) {
  return verifiedTransaction(ref, account, method, { method, args: args.map(String) }, realm);
}

const [{ block }, originalClinic] = await Promise.all([rpc("block", { height: snapshot.height }), readClinic(clinic)]);
assert.equal(block.header.chain_id, NETWORK);
assert.equal(Number(block.header.height), snapshot.height);
assert.equal(Math.floor(Date.parse(block.header.time) / 1000), snapshot.time);
assert.ok(originalClinic.accepted && originalClinic.issuers.length === 2);
assert.equal(originalClinic.teams.length, roster.length);

// qeval does not guarantee a historical VM state at the requested block.
// Build the pinned baseline from committed Issue calls, then compare with
// immutable pre-settlement receipts and the untouched revision-one bookings.
async function verifyIssue(slot, index) {
  const ref = snapshot.issues[index];
  assert.equal(slot.id, index + 1);
  assert.equal(slot.revision, 1);
  assert.equal(slot.active, true);
  assert.ok(slot.start > snapshot.time && originalClinic.issuers.includes(slot.issuer));
  assert.equal(originalClinic.teams.find(team => team.address === slot.holder)?.alias, slot.alias);
  assert.ok(index === 0 || snapshot.issues[index - 1].height < ref.height);
  const result = await verifiedCall(ref, slot.issuer, "Issue", [clinic, slot.start, slot.holder]);
  assert.equal(result.error, undefined);
  assert.equal(result.returnID, slot.id);
}

for (let index = 0; index < roster.length; index += 4) {
  await Promise.all(roster.slice(index, index + 4).map((slot, offset) => verifyIssue(slot, index + offset)));
}

const plan = findRecoveryPlan(roster, preferences, { chainTime: snapshot.time });
assert.equal(preferences.filter(entry => entry.kind === "needs-move").length, 9);
assert.equal(plan.optimal.rescued, 8);
assert.equal(plan.pairOnly.rescued, 4);
assert.deepEqual(plan.unresolved.map(slot => slot.alias), ["Team I"]);
const expectedRoster = new Map(roster.map(slot => [slot.id, slot]));
const expectedCycles = new Set(plan.optimal.cycles.map(cycle => cycle.slots.map(slot => slot.id).join(",")));
assert.equal(settlements.length, expectedCycles.size);

for (const exchange of settlements) {
  assert.ok(expectedCycles.delete(exchange.slots.join(",")), "The receipt is not one of the original planned exchanges.");
  const receipt = await readReceipt(clinic, exchange.proposal);
  assert.deepEqual([receipt.clinic, receipt.proposal, receipt.height], [clinic, exchange.proposal, exchange.height]);
  assert.deepEqual(receipt.before, exchange.slots.map(id => expectedRoster.get(id)));
  assert.equal(receipt.after.length, receipt.before.length);
  const result = await verifiedCall(exchange, receipt.before[0].holder, "Settle", [clinic, exchange.proposal]);
  assert.equal(result.error, undefined);
  for (const [index, slot] of receipt.before.entries()) {
    const incoming = receipt.before[(index + receipt.before.length - 1) % receipt.before.length];
    const updated = { ...slot, holder: incoming.holder, alias: incoming.alias, revision: slot.revision + 1 };
    assert.deepEqual(receipt.after[index], updated);
    expectedRoster.set(slot.id, updated);
  }
}
assert.deepEqual(await readRoster(clinic), [...expectedRoster.values()]);

const denial = new Map([
  ["proposal is stale", /^A booking changed\./],
  ["all holders must approve", /^Every team must approve this proposal/],
]);
assert.deepEqual(refusals.map(ref => ref.reason), [...denial.keys()]);
for (const ref of refusals) {
  assert.ok(roster.some(slot => slot.holder === ref.signer));
  assert.ok(ref.height > snapshot.height);
  const result = await verifiedCall(ref, ref.signer, "Settle", [clinic, ref.proposal]);
  assert.match(result.error, denial.get(ref.reason));
}

const latestTransfers = new Map();
for (const ref of [...crossClinicSettlements].sort((a, b) => a.height - b.height)) {
  assert.ok(ref.kind === "swap" || ref.kind === "vacancy");
  const move = ref.kind === "vacancy";
  const [transfer, receipt] = await Promise.all([readTransfer(ref.id, RELEASE_REALM), readTransferReceipt(ref.id, RELEASE_REALM)]);
  assert.equal(transfer.state, "settled");
  assert.deepEqual([transfer.id, receipt.id, receipt.height], [ref.id, ref.id, ref.height]);
  assert.deepEqual(transfer.legs, receipt.legs);
  assert.deepEqual(transfer.participants.map(item => item.role), move ? [0, 2, 3] : [0, 1, 2, 3]);
  assert.ok(transfer.participants.every(item => item.approved));
  const signer = transfer.participants.find(item => item.role === (move ? 3 : 2)).account;
  const result = await verifiedCall(ref, signer, "SettleTransfer", [ref.id], RELEASE_REALM);
  assert.equal(result.error, undefined);
  const [left, right] = receipt.legs;
  assert.notEqual(left.clinic, right.clinic);
  assert.equal(Boolean(right.before.holder), !move);
  assert.equal(left.after.holder, right.before.holder);
  assert.equal(right.after.holder, left.before.holder);
  for (const { clinic: id, before, after } of receipt.legs) {
    assert.deepEqual(after, { ...before, holder: after.holder, alias: after.alias, revision: before.revision + 1 });
    const latest = latestTransfers.get(id) ?? new Map();
    latest.set(after.id, after);
    latestTransfers.set(id, latest);
  }
}
for (const [id, affected] of latestTransfers) {
  const current = await readRoster(id, RELEASE_REALM);
  for (const [slot, booked] of affected) assert.deepEqual(current.find(entry => entry.id === slot), booked);
}
if (crossClinicRefusal) {
  const result = await verifiedCall(crossClinicRefusal, crossClinicRefusal.signer, "SettleTransfer", [crossClinicRefusal.id], RELEASE_REALM);
  assert.match(result.error, /^A booking changed\./);
}

async function verifyDuringClinic(record, realm = RECOVERY_REALM) {
  assert.equal(record.chain, NETWORK);
  assert.equal(record.synthetic, true);
  const evidence = record.duringClinic;
  assert.equal(evidence.realm, realm);
  const { clinic: id, proposal: proposalID, opened, middleApprovals, finalSigner } = evidence;
  const [current, exact, receipt, roster, { block: openingBlock }, { block: settlementBlock }] = await Promise.all([
    readClinic(id, realm), readProposal(id, proposalID, realm), readReceipt(id, proposalID, realm),
    readRoster(id, realm), rpc("block", { height: opened.height }), rpc("block", { height: evidence.height }),
  ]);
  const openedAt = Math.floor(Date.parse(openingBlock.header.time) / 1000);
  assert.deepEqual([openingBlock.header.chain_id, Number(openingBlock.header.height)], [NETWORK, opened.height]);
  assert.deepEqual([settlementBlock.header.chain_id, Number(settlementBlock.header.height), Math.floor(Date.parse(settlementBlock.header.time) / 1000)],
    [NETWORK, evidence.height, evidence.settledAt]);
  assert.ok(current.start <= openedAt && openedAt <= receipt.time && receipt.time < current.cutoff);
  assert.deepEqual([exact.clinic, exact.id, exact.state, exact.moves.length], [id, proposalID, "settled", 4]);
  assert.deepEqual([receipt.clinic, receipt.proposal, receipt.height, receipt.time], [id, proposalID, evidence.height, evidence.settledAt]);
  assert.deepEqual([evidence.before, evidence.after], [receipt.before, receipt.after]);
  if (realm === RECOVERY_REALM) assert.equal(recoveryApprovalHistory(record, realm, exact, receipt)?.length, id === 1 ? 5 : 4);
  assert.ok(exact.moves.every(move => move.approved));
  assert.deepEqual(exact.moves.map(move => move.holder), receipt.before.map(slot => slot.holder));
  assert.deepEqual(receipt.before, exact.moves.map(move => move.gives));
  assert.deepEqual(exact.moves.map(move => move.receives), [...receipt.after.slice(1), receipt.after[0]]);
  const argumentsForCycle = [id, ...receipt.before.map(slot => slot.id), ...receipt.before.map(slot => slot.revision), exact.expiry];
  const proposed = await verifiedCall(opened, receipt.before[0].holder, "ProposeCycle", argumentsForCycle, realm);
  assert.equal(proposed.error, undefined);
  assert.equal(proposed.returnID, proposalID);
  assert.equal(middleApprovals.length, 2);
  const signed = [opened, ...middleApprovals, evidence];
  assert.ok(signed.every((ref, index) => index === 0 || signed[index - 1].height < ref.height));
  assert.equal(new Set(signed.map(ref => ref.hash)).size, 4);
  assert.deepEqual([...middleApprovals.map(item => item.signer), finalSigner], receipt.before.slice(1).map(slot => slot.holder));
  assert.equal(new Set(receipt.before.map(slot => slot.holder)).size, 4);
  for (const approval of middleApprovals) {
    assert.equal((await verifiedCall(approval, approval.signer, "Approve", [id, proposalID, true], realm)).error, undefined);
  }
  const settled = await verifiedCall(evidence, finalSigner, "ApproveAndSettle", [id, proposalID], realm);
  assert.equal(settled.error, undefined);
  for (const [index, before] of receipt.before.entries()) {
    const prior = receipt.before[(index + 3) % 4];
    const after = { ...before, holder: prior.holder, alias: prior.alias, revision: before.revision + 1 };
    assert.ok(before.start > receipt.time);
    assert.deepEqual(receipt.after[index], after);
    assert.deepEqual(roster.find(slot => slot.id === after.id), after);
  }
  return { current, receipt, roster, openedAt, argumentsForCycle };
}

assert.deepEqual([fixture.duringClinic.clinic, fixture.duringClinic.proposal], [1, 1]);
const { calendarRefusal, opened, earlyRefusal, unchanged } = fixture.duringClinic;
const original = await verifyDuringClinic(fixture);
assert.ok(calendarRefusal.height < opened.height);
const conflict = await verifiedCall(calendarRefusal, original.receipt.before[0].holder, "ProposeCycle",
  original.argumentsForCycle, RECOVERY_REALM);
assert.match(conflict.error, /^A holder has an overlapping appointment\./);
const rejected = await verifiedCall(earlyRefusal, earlyRefusal.signer, "ApproveAndSettle",
  [fixture.duringClinic.clinic, fixture.duringClinic.proposal], RECOVERY_REALM);
assert.match(rejected.error, /^Another team’s approval is still missing\./);
assert.ok(unchanged.revision === 1 && original.receipt.before.every(slot => slot.id !== unchanged.id));
assert.deepEqual(original.roster.find(slot => slot.id === unchanged.id), unchanged);

async function verifyHostedReplay(record, realm, id) {
  assert.deepEqual([record.duringClinic.clinic, record.duringClinic.proposal], [id, 1]);
  const featured = await verifyDuringClinic(record, realm);
  const { replay } = record;
  assert.deepEqual(replay.snapshot, { ...record.duringClinic.opened, time: featured.openedAt });
  assert.equal(replay.preferences.length, 4);
  assert.ok(replay.preferences.every(preference => preference.kind === "needs-move"));
  const recovered = findRecoveryPlan(replay.roster, replay.preferences, { chainTime: featured.openedAt, maxCycleSize: 4 });
  assert.deepEqual([recovered.optimal.rescued, recovered.pairOnly.rescued], [4, 0]);
  assert.deepEqual(recovered.optimal.cycles.map(cycle => cycle.slots), [featured.receipt.before]);

  // The signed issuance batches establish all 12 original bookings without historical VM reads.
  assert.equal(replay.roster.length, 12);
  assert.ok(featured.current.accepted);
  assert.equal(new Set(featured.current.issuers).size, 2);
  assert.equal(featured.current.teams.length, 12);
  assert.equal(new Set(replay.roster.map(slot => slot.holder)).size, 12);
  assert.equal(replay.issueBatches.length, featured.current.issuers.length);
  for (const [index, slot] of replay.roster.entries()) {
    assert.deepEqual([slot.id, slot.revision, slot.active], [index + 1, 1, true]);
    assert.equal(featured.current.teams.find(team => team.address === slot.holder)?.alias, slot.alias);
  }
  assert.ok(replay.issueBatches[0].height < replay.issueBatches[1].height);
  await Promise.all(replay.issueBatches.map(async (ref, index) => {
    const issuer = featured.current.issuers[index];
    const appointments = replay.roster.filter(slot => slot.issuer === issuer);
    assert.equal(appointments.length, 6);
    assert.ok(ref.height < replay.snapshot.height);
    const calls = appointments.map(slot => ({ method: "Issue", args: [id, slot.start, slot.holder].map(String) }));
    const result = await verifiedTransaction(ref, issuer, "Issue batch", { calls }, realm);
    assert.equal(result.error, undefined);
    const indexed = await rpc("tx", { hash: `0x${ref.hash}` });
    assert.equal(Number(indexed.height), ref.height);
    const issuedIds = [...atob(indexed.tx_result.ResponseBase.Data).matchAll(/\((\d+) int\)/g)].map(match => Number(match[1]));
    assert.deepEqual(issuedIds, appointments.map(slot => slot.id));
  }));
  for (const slot of featured.receipt.before) assert.deepEqual(replay.roster.find(row => row.id === slot.id), slot);
  const confirmedById = new Map(featured.receipt.after.map(slot => [slot.id, slot]));
  const finalRoster = replay.roster.map(slot => confirmedById.get(slot.id) ?? slot);
  assert.deepEqual(featured.roster, finalRoster);
  assert.equal(replay.roster.filter(slot => !confirmedById.has(slot.id)).length, 8);
  return featured;
}

const hosted = JSON.parse(await readFile(new URL("../public/hosted-recovery-proof.json", import.meta.url), "utf8"));
await verifyHostedReplay(hosted, RECOVERY_REALM, 10);

const consent = JSON.parse(await readFile(new URL("../public/hosted-recovery-v5-proof.json", import.meta.url), "utf8"));
const consented = await verifyHostedReplay(consent, CONSENT_REALM, 4);
const { clinic: consentClinic, setup, replay: consentReplay } = consent;
assert.equal(consentClinic, consent.duringClinic.clinic);
assert.equal(consented.current.revision, 13);
const [deskA, deskB] = consented.current.issuers;
const { start, end, cutoff } = consented.current;
const [created, enrolled, accepted] = await Promise.all([
  verifiedCall(setup.create, deskA, "Create", [deskB, start, end, cutoff], CONSENT_REALM),
  verifiedTransaction(setup.enroll, deskA, "Enroll batch", { calls: consented.current.teams.map(team => ({
    method: "Enroll", args: [String(consentClinic), team.address, team.alias],
  })) }, CONSENT_REALM),
  verifiedCall(setup.accept, deskB, "Accept", [consentClinic, 13], CONSENT_REALM),
]);
assert.ok([created, enrolled, accepted].every(tx => tx.error === undefined));
assert.equal(created.returnID, consentClinic);
assert.ok(setup.create.height < setup.enroll.height && setup.enroll.height < setup.accept.height &&
  setup.accept.height < consentReplay.issueBatches[0].height);
assert.deepEqual(consentReplay.roster.filter(slot => slot.start <= consented.openedAt).map(slot => slot.id), [3, 9]);
assert.deepEqual(await Promise.all(consented.receipt.after.map(slot => readBookingConfirmed(consentClinic, slot, CONSENT_REALM))),
  [true, true, true, true]);

console.log(`Onyx recovery verified: ${roster.length} initial Issue calls, 8 of 9 matched versus 4 of 9 with pairs, ` +
  `${settlements.length} settlements, ${refusals.length} expected refusals, ${crossClinicSettlements.length} V3 receipts, ` +
  "the V4 early-settlement refusal, and Clinic #10’s 12 original Issue calls, four approvals, four recovered bookings and eight unchanged bookings.");
console.log("V5 Clinic #4 verified: two desks issued the 12 original bookings, four exact signed approvals settled four moves, " +
  "eight bookings stayed unchanged, and all four replacement revisions are holder-confirmed. The replay matches four requests versus zero with pairs.");
