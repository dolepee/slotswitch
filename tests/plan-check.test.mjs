import assert from "node:assert/strict";
import test from "node:test";
import { checkReceipt, compareAllocation } from "../src/planCheck.ts";

const slot = (id, holder, revision = 1) => ({ id, issuer: id % 2 ? "g1deskA" : "g1deskB", holder, alias: "T" + id, start: 1_800_000_000 + id * 3600, revision, active: true });
const roster = [1,2,3,4,5,6].map(id => slot(id, "g1team" + id));
const before = [1,3,5].map(id => roster[id-1]);
const after = before.map((s, i) => ({ ...s, holder: before[(i + 2) % 3].holder, alias: before[(i + 2) % 3].alias, revision: s.revision + 1 }));
const receipt = { clinic: 1, proposal: 9, height: 100, time: 1_800_000_000, before, after };
const proposal = { clinic: 1, id: 9, state: "settled", expiry: 0, moves: before.map((s, i) => ({ holder: s.holder, gives: s, receives: after[(i + 1) % before.length], approved: true })) };
const settledRoster = roster.map(s => after.find(a => a.id === s.id) ?? s);

test("a well-formed receipt passes", () => {
  assert.deepEqual(checkReceipt(settledRoster, receipt, proposal), { ok: true, errors: [] });
});

test("a revision that did not advance is caught", () => {
  const bad = { ...receipt, after: after.map((s, i) => i === 1 ? { ...s, revision: s.revision + 1 } : s) };
  assert.equal(checkReceipt(settledRoster, bad, proposal).ok, false);
});

test("a rotation to the wrong holder is caught", () => {
  const bad = { ...receipt, after: after.map((s, i) => i === 0 ? { ...s, holder: "g1stranger" } : s) };
  assert.equal(checkReceipt(settledRoster, bad, proposal).ok, false);
});

test("a slot that moved again after settlement is caught", () => {
  const drifted = settledRoster.map(s => s.id === 3 ? { ...s, revision: s.revision + 1 } : s);
  assert.equal(checkReceipt(drifted, receipt, proposal).ok, false);
});

test("a missing approval is caught", () => {
  const unapproved = { ...proposal, moves: proposal.moves.map((m, i) => i ? m : { ...m, approved: false }) };
  assert.equal(checkReceipt(settledRoster, receipt, unapproved).ok, false);
});

test("an independent allocation is compared slot by slot", () => {
  assert.equal(compareAllocation(after, receipt).ok, true);
  assert.equal(compareAllocation([{ ...after[0], holder: "g1someone" }], receipt).ok, false);
});

test("a partial receipt fails cleanly and approval must name the exact move", () => {
  assert.equal(checkReceipt(settledRoster, { ...receipt, after: after.slice(0, -1) }, proposal).ok, false);
  const other = { ...proposal, moves: proposal.moves.map((m, i) => i ? m : { ...m, receives: after[0] }) };
  assert.equal(checkReceipt(settledRoster, receipt, other).ok, false);
  assert.equal(compareAllocation([after[0], after[0], after[0]], receipt).ok, false);
});
