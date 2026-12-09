import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { recompute } from "../src/planRecompute.ts";

const { replay, duringClinic } = JSON.parse(readFileSync(new URL("../public/hosted-recovery-v5-proof.json", import.meta.url)));
const inputs = { roster: replay.roster, preferences: replay.preferences, chainTime: replay.snapshot.time };
test("published inputs recover four, pairs recover none, and a changed answer recovers none", () => {
  assert.deepEqual(recompute(inputs, duringClinic.after), { optimum: { rescued: 4, helpers: 0 }, allocationOptimal: true });
  assert.equal(recompute({ ...inputs, maxCycleSize: 2 }).optimum.rescued, 0);
  const preferences = inputs.preferences.map(p => p.slotId === replay.focusSlot ? { ...p, acceptableSlotIds: [] } : p);
  assert.deepEqual(recompute({ ...inputs, preferences }, duringClinic.after), { optimum: { rescued: 0, helpers: 0 }, allocationOptimal: false });
  assert.equal(recompute({ ...inputs, preferences }, []).allocationOptimal, true);
});
test("stale availability is not applied to a replacement holder or revision", () => {
  const preferences = inputs.preferences.map(p => p.slotId === replay.focusSlot ? { ...p, slotRevision: p.slotRevision - 1 } : p);
  assert.equal(recompute({ ...inputs, preferences }).optimum.rescued, 0);
});
test("opposite rotations on the same three bookings can both be optimal", () => {
  const roster = inputs.roster.filter(s => s.start > inputs.chainTime + 1).slice(0, 3);
  const preferences = roster.map(s => ({ slotId: s.id, holder: s.holder, slotRevision: s.revision, kind: "needs-move", acceptableSlotIds: roster.filter(t => t !== s).map(t => t.id) }));
  for (const direction of [1, 2]) {
    const moved = roster.map((s, i) => ({ id: s.id, holder: roster[(i + direction) % 3].holder }));
    assert.equal(recompute({ ...inputs, roster, preferences }, moved).allocationOptimal, true);
  }
});
