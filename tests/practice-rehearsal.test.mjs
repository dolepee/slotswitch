import assert from "node:assert/strict";
import test from "node:test";
import { startPractice, planBackup, settleRefusal, withdrawOriginal, approveReplacement, settlePractice, practiceSignature } from "../src/practiceRehearsal.ts";

const ids = r => r.cycles.map(c => c.slots.map(s => s.id));

test("while the original can settle, the backup is only a draft", () => {
  const state = startPractice();
  const backup = planBackup(state);
  assert.equal(backup.state, "draft");
  assert.equal(backup.rescued, 3);
  assert.deepEqual(ids(backup), [[1, 7, 2, 10]]);
  assert.equal(backup.cycles[0].helpers, 1);
});

test("the original refuses to settle until every holder approves", () => {
  const state = startPractice();
  const approvals = state.original.moves.filter(m => m.approved).map(m => m.holder);
  assert.equal(settleRefusal(state, state.original, approvals), "all holders must approve");
  const all = state.original.moves.map(m => m.holder);
  assert.equal(settleRefusal(state, state.original, all), undefined);
});

test("a booking edit between approval and settle makes the plan stale", () => {
  const state = startPractice();
  const edited = { ...state, roster: state.roster.map(s => s.id === 7 ? { ...s, revision: s.revision + 1 } : s) };
  const all = state.original.moves.map(m => m.holder);
  assert.equal(settleRefusal(edited, state.original, all), "proposal is stale");
});

test("withdrawal is terminal: the backup becomes ready and the original cannot settle", () => {
  const state = withdrawOriginal(startPractice());
  assert.equal(planBackup(state).state, "ready");
  assert.equal(settleRefusal(state, state.original, [state.excluded]), "proposal is closed");
});

test("the replacement recovers three requests with one helper and no inherited approvals", () => {
  const state = withdrawOriginal(startPractice());
  const cycle = planBackup(state).cycles[0].slots;
  const stale = state.original.moves.map(m => m.holder);
  assert.equal(settlePractice(state, cycle, stale.map(holder => ({ holder, signature: practiceSignature(1, holder, [] ) }))).refusal, "all holders must approve");
  const fresh = approveReplacement(state, cycle);
  const done = settlePractice(state, cycle, fresh);
  assert.equal(done.settled, true);
  assert.equal(done.moved, 4);
  assert.equal(done.unchanged, 8);
  const moved = done.roster.filter(s => s.revision === 2).map(s => s.id).sort((a, b) => a - b);
  assert.deepEqual(moved, [1, 2, 7, 10]);
  assert.equal(done.roster[7].revision, 1, "the excluded team's booking is untouched");
});

test("a signature for another plan is rejected", () => {
  const state = withdrawOriginal(startPractice());
  const cycle = planBackup(state).cycles[0].slots;
  const forged = cycle.map(s => ({ holder: s.holder, signature: practiceSignature(99, s.holder, []) }));
  assert.equal(settlePractice(state, cycle, forged).refusal, "all holders must approve");
});

test("the replacement stays blocked until the original closes and every team approves", () => {
  const open = startPractice();
  const cycle = planBackup(open).cycles[0].slots;
  assert.equal(settlePractice(open, cycle, approveReplacement(open, cycle)).refusal, "replacement is not ready");
  const closed = withdrawOriginal(open);
  const approvals = approveReplacement(closed, cycle);
  assert.equal(settlePractice(closed, cycle, approvals.slice(0, -1)).settled, false);
  assert.equal(settlePractice(closed, cycle, approvals).settled, true);
});
