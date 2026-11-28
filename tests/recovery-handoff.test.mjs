import assert from "node:assert/strict";
import { test } from "node:test";
import { RECOVERY_REALM, RELEASE_REALM } from "../src/chain.ts";
import { answerKey, handoffChanges, makeHandoff, mergeHandoff, readHandoff, reviewHandoff } from "../src/Recovery.handoff.ts";

const clinic = 71;
const roster = ["a", "c", "d"].map((letter, index) => ({ id: index + 1, revision: index + 2, alias: letter,
  holder: "g1" + letter.repeat(38), issuer: "issuer", start: 900 + 900 * index, active: true }));
const [left, middle, right] = roster.map((slot, index) => ({ slotId: slot.id, slotRevision: slot.revision,
  holder: slot.holder, kind: "needs-move", acceptableSlotIds: index === 2 ? [] : [index === 0 ? 3 : 1] }));

test("handoff binds every answer to the clinic and exact source and destination bookings", () => {
  const exportFile = makeHandoff(RECOVERY_REALM, clinic, roster, [left, middle, right]);
  const imported = readHandoff(JSON.stringify(exportFile), RECOVERY_REALM, clinic);
  assert.deepEqual(reviewHandoff(imported, roster), { answers: [left, middle, right], stale: 0 });
  const revised = roster.map(slot => slot.id === 3 ? { ...slot, revision: slot.revision + 1 } : slot);
  assert.deepEqual(reviewHandoff(imported, revised), { answers: [middle], stale: 2 });
  assert.throws(() => readHandoff(JSON.stringify(exportFile), RELEASE_REALM, clinic), /different clinic or version/);
  assert.throws(() => readHandoff(JSON.stringify(exportFile), RECOVERY_REALM, clinic + 1), /different clinic or version/);
});

test("handoff rejects ambiguous files and destinations inconsistent with the recorded availability", () => {
  const exportFile = makeHandoff(RECOVERY_REALM, clinic, roster, [left]);
  assert.throws(() => readHandoff(JSON.stringify({ ...exportFile, answers: [...exportFile.answers, ...exportFile.answers] }),
    RECOVERY_REALM, clinic), /invalid answers/);
  const incorrect = [{ ...exportFile.answers[0], destinations: [{ ...exportFile.answers[0].destinations[0], slotId: 2 }] }];
  assert.throws(() => readHandoff(JSON.stringify({ ...exportFile, answers: incorrect }), RECOVERY_REALM, clinic), /invalid answers/);
});

test("handoff never changes a conflicting answer without review of that saved value", () => {
  const saved = [{ ...left, kind: "can-help", acceptableSlotIds: [2], origin: "organizer" }];
  const choices = [left, right];
  assert.deepEqual(handoffChanges([{ ...saved[0], origin: "handoff" }], saved), []);
  const initial = mergeHandoff(choices, saved, new Map());
  assert.deepEqual(initial, { added: 1, answers: [...saved, { ...right, origin: "handoff" }] });
  const replacements = new Map([[left.slotId, answerKey(saved[0])]]);
  assert.deepEqual(mergeHandoff(choices, saved, replacements), {
    added: 2, answers: [{ ...left, origin: "handoff" }, { ...right, origin: "handoff" }],
  });
  const edited = [{ ...saved[0], acceptableSlotIds: [] }];
  assert.deepEqual(mergeHandoff(choices, edited, replacements), { added: 1, answers: [...edited, { ...right, origin: "handoff" }] });
});
