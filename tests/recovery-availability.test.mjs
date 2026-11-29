import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAvailabilityEdit, boundedAvailability, withAvailabilityLock } from "../src/Recovery.availability.ts";
import { answerKey, mergeHandoff } from "../src/Recovery.handoff.ts";

const answer = (slotId, acceptableSlotIds = []) => ({ slotId, slotRevision: 1,
  holder: "g1" + "a".repeat(38), kind: "needs-move", acceptableSlotIds, origin: "organizer" });
const first = answer(1, [2]);
const second = answer(2, [3]);
const third = answer(3, [1]);

test("a stale planning tab preserves an answer accepted in another tab", () => {
  const tabA = [first];
  const afterTabB = applyAvailabilityEdit(tabA, { slotId: 2, next: second }).answers;
  // Reproduce the former whole-list save: the second answer disappeared.
  const formerSave = [...tabA.filter(item => item.slotId !== 3), third];
  assert.equal(formerSave.some(item => item.slotId === 2), false);
  const merged = applyAvailabilityEdit(afterTabB, { slotId: 3, next: third });
  assert.equal(merged.applied, true);
  assert.deepEqual(merged.answers, [first, second, third]);
});

test("clearing a reviewed answer preserves unrelated answers added in another tab", () => {
  const cleared = applyAvailabilityEdit([first, second], { slotId: 1, reviewed: first });
  assert.equal(cleared.applied, true);
  assert.deepEqual(cleared.answers, [second]);
});

test("same-team edits, clears and unseen new answers require an explicit new review", () => {
  const changed = { ...first, acceptableSlotIds: [3], origin: "reply" };
  const saved = [changed, second];
  for (const edit of [
    { slotId: 1, reviewed: first, next: { ...first, kind: "can-help" } },
    { slotId: 1, reviewed: first },
    { slotId: 1, next: first },
  ]) {
    assert.deepEqual(applyAvailabilityEdit(saved, edit), { applied: false, answers: saved, current: changed });
  }
  assert.deepEqual(applyAvailabilityEdit([second], { slotId: 1, reviewed: first, next: first }),
    { applied: false, answers: [second], current: undefined });
});

test("an explicitly reviewed replacement is rechecked against subsequent changes", () => {
  const changed = { ...first, acceptableSlotIds: [3], origin: "reply" };
  const attempted = { ...first, kind: "can-help" };
  const edit = { slotId: 1, reviewed: changed, next: attempted };
  assert.deepEqual(applyAvailabilityEdit([changed, second], edit), { applied: true, answers: [second, attempted] });
  const changedAgain = { ...changed, acceptableSlotIds: [] };
  assert.equal(applyAvailabilityEdit([changedAgain, second], edit).applied, false);
});

test("review identity includes provenance and ignores only destination ordering", () => {
  const saved = { ...first, acceptableSlotIds: [2, 3] };
  const reordered = { ...saved, acceptableSlotIds: [3, 2] };
  assert.equal(applyAvailabilityEdit([saved], { slotId: 1, reviewed: reordered, next: first }).applied, true);
  assert.equal(applyAvailabilityEdit([{ ...saved, origin: "handoff" }],
    { slotId: 1, reviewed: saved, next: first }).applied, false);
});

function serialLocks() {
  const queues = new Map();
  return { request(name, operation) {
    const current = (queues.get(name) ?? Promise.resolve()).then(operation);
    queues.set(name, current.catch(() => {}));
    return current;
  } };
}

test("simultaneous tab commits read and merge inside one clinic lock", async () => {
  const locks = serialLocks();
  let stored = [first];
  const commit = edit => withAvailabilityLock("clinic-71", locks, shared => {
    assert.equal(shared, true);
    const next = applyAvailabilityEdit(stored, edit);
    if (next.applied) stored = next.answers;
    return next;
  });
  const results = await Promise.all([
    commit({ slotId: 2, next: second }),
    commit({ slotId: 3, next: third }),
  ]);
  assert.equal(results.every(result => result.applied), true);
  assert.deepEqual(stored, [first, second, third]);
});

test("handoff imports use the same serialized read and preserve concurrent saves", async () => {
  const locks = serialLocks();
  let stored = [first];
  const changed = { ...first, acceptableSlotIds: [3] };
  const [edit, handoff] = await Promise.all([
    withAvailabilityLock("clinic-71", locks, () => {
      const result = applyAvailabilityEdit(stored, { slotId: 1, reviewed: first, next: changed });
      stored = result.answers;
      return result;
    }),
    withAvailabilityLock("clinic-71", locks, () => {
      const result = mergeHandoff([{ ...first, kind: "can-help" }, second], stored,
        new Map([[1, answerKey(first)]]));
      stored = result.answers;
      return result;
    }),
  ]);
  assert.equal(edit.applied, true);
  assert.equal(handoff.added, 1);
  assert.deepEqual(stored, [changed, { ...second, origin: "handoff" }]);
});

test("missing or rejected Web Locks permit only an explicit in-memory fallback", async () => {
  const seen = [];
  await withAvailabilityLock("clinic-71", undefined, shared => seen.push(shared));
  await withAvailabilityLock("clinic-71", { request: async () => { throw new Error("blocked"); } },
    shared => seen.push(shared));
  assert.deepEqual(seen, [false, false]);
  let runs = 0;
  await assert.rejects(() => withAvailabilityLock("clinic-71", serialLocks(), () => {
    runs++;
    throw new Error("operation failed");
  }), /operation failed/);
  assert.equal(runs, 1);
});

test("canceling and reissuing a full roster keeps the new thirteenth stored answer across commit and reload", () => {
  const previous = Array.from({ length: 12 }, (_, index) => answer(index + 1));
  const replacement = answer(13, [2]);
  const roster = [...previous.slice(1), replacement].map(item => ({ id: item.slotId,
    revision: item.slotRevision, holder: item.holder, active: true }));
  const legacy = applyAvailabilityEdit(previous, { slotId: 13, next: replacement }).answers;
  assert.equal(legacy.slice(0, 12).some(item => item.slotId === 13), false);
  const expected = [...previous.slice(1), replacement];
  assert.deepEqual(boundedAvailability(legacy, roster), expected);
  const committed = boundedAvailability(legacy, roster);
  assert.equal(committed.length, 12);
  assert.deepEqual(boundedAvailability(JSON.parse(JSON.stringify(committed)), roster), expected);
  // A changed identity on a still-current slot remains visible for review.
  const changedRoster = [{ ...roster.at(-1), revision: 2 }];
  assert.equal(boundedAvailability(legacy, changedRoster)[0].slotId, 13);
});
