import assert from "node:assert/strict";
import { test } from "node:test";
import { findRecoveryPlan } from "../src/recovery.ts";

const chainTime = 100;
const roster = [..."ABCDEFGHIJKL"].map((alias, index) => Object.freeze({
  id: index + 1,
  issuer: index % 2 ? "desk-b" : "desk-a",
  holder: `holder-${alias}`,
  alias,
  start: 900 * (index + 1),
  revision: 1,
  active: true,
}));
const idFor = alias => alias.charCodeAt(0) - 64;
const preference = (alias, choices, kind = "needs-move") => Object.freeze({
  slotId: idFor(alias),
  slotRevision: 1,
  holder: `holder-${alias}`,
  kind,
  acceptableSlotIds: Object.freeze([...choices].map(idFor)),
});
const fullClinic = Object.freeze([
  preference("A", "BD"), preference("B", "C"), preference("C", "A"),
  preference("D", "AE"), preference("E", "F"), preference("F", "D"),
  preference("G", "H"), preference("H", "G"), preference("I", ""),
]);
const aliases = plan => plan.cycles.map(cycle => cycle.slots.map(slot => slot.alias).join(""));

test("maximizes disjoint two- and three-team recovery across a full clinic", () => {
  const result = findRecoveryPlan(Object.freeze(roster), fullClinic, { chainTime });

  assert.deepEqual(aliases(result.optimal), ["ABC", "DEF", "GH"]);
  assert.deepEqual(aliases(result.pairOnly), ["AD", "GH"]);
  assert.equal(result.optimal.rescued, 8);
  assert.equal(result.optimal.helpers, 0);
  assert.equal(result.pairOnly.rescued, 4);
  assert.deepEqual(result.unresolved.map(slot => slot.alias), ["I"]);
});

test("plans keep fresh revisions and remove unavailable bookings from either side of every cycle", () => {
  const changed = roster.map(slot => {
    if (slot.alias === "F") return { ...slot, revision: 2 };
    if (slot.alias === "G") return { ...slot, holder: "different-holder" };
    return slot;
  });
  const result = findRecoveryPlan(changed, fullClinic, { chainTime });
  assert.deepEqual(aliases(result.optimal), ["ABC"]);
  assert.deepEqual(result.unresolved.map(slot => slot.alias), ["D", "E", "H", "I"]);

  const renewed = fullClinic.map(row => row.slotId === idFor("F") ? { ...row, slotRevision: 2 } : row);
  const restored = findRecoveryPlan(changed, renewed, { chainTime });
  assert.deepEqual(aliases(restored.optimal), ["ABC", "DEF"]);
  assert.deepEqual(restored.optimal.cycles[1].slots.map(slot => slot.revision), [1, 1, 2]);

  const inactive = roster.map(slot => slot.alias === "E" ? { ...slot, active: false } : slot);
  const remaining = findRecoveryPlan(inactive, fullClinic, { chainTime: roster[0].start, excludedSlotIds: [idFor("G")] });
  assert.deepEqual(aliases(remaining.optimal), []);
  assert.deepEqual(remaining.unresolved.map(slot => slot.alias), ["B", "C", "D", "F", "H", "I"]);
});

test("moves the fewest helpers and uses canonical slot order when the results tie", () => {
  const preferences = [
    preference("A", "DBC"), preference("B", "A", "can-help"), preference("C", "A", "can-help"),
    preference("D", "E", "can-help"), preference("E", "A", "can-help"),
  ];
  const result = findRecoveryPlan(roster, preferences, { chainTime });
  const reordered = preferences.toReversed().map(row => ({ ...row, acceptableSlotIds: row.acceptableSlotIds.toReversed() }));

  assert.deepEqual(aliases(result.optimal), ["AB"]);
  assert.equal(result.optimal.rescued, 1);
  assert.equal(result.optimal.helpers, 1);
  assert.deepEqual(findRecoveryPlan(roster.toReversed(), reordered, { chainTime }), result);
  assert.deepEqual(aliases(findRecoveryPlan(roster, [preference("B", "C", "can-help"), preference("C", "B", "can-help")],
    { chainTime }).optimal), []);
});

test("recovers a four-team ring while keeping the legacy and pair-only limits", () => {
  const clinic = roster.slice(0, 5);
  const preferences = [
    preference("A", "B"), preference("B", "C"), preference("C", "D"), preference("D", "A"),
  ];
  assert.deepEqual(aliases(findRecoveryPlan(clinic, preferences, { chainTime }).optimal), []);
  const result = findRecoveryPlan(clinic, preferences, { chainTime, maxCycleSize: 4 });
  assert.deepEqual(aliases(result.optimal), ["ABCD"]);
  assert.equal(result.optimal.rescued, 4);
  assert.equal(result.pairOnly.rescued, 0);
  assert.deepEqual(result.unresolved, []);
});

test("drops a direction that conflicts with a booked calendar and excludes started slots", () => {
  const clinic = roster.slice(0, 4);
  const preferences = [
    preference("A", "B"), preference("B", "AC"), preference("C", "D"), preference("D", "A"),
  ];
  const options = { chainTime, maxCycleSize: 4 };
  assert.deepEqual(aliases(findRecoveryPlan(clinic, preferences, options).optimal), ["ABCD"]);
  const canMove = (from, to) => from.alias !== "B" || to.alias !== "C";
  const blocked = findRecoveryPlan(clinic, preferences, { ...options, canMove });
  assert.deepEqual(aliases(blocked.optimal), ["AB"]);
  assert.deepEqual(blocked.unresolved.map(slot => slot.alias), ["C", "D"]);
  assert.deepEqual(aliases(findRecoveryPlan(clinic, preferences, { ...options, chainTime: clinic[0].start }).optimal), []);
});

test("matches independent exhaustive assignments on varied compatibility graphs", () => {
  const clinic = roster.slice(0, 7);
  let seed = 46371;
  const coin = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed < 2 ** 31;
  };

  function exhaustive(preferences, maxCycle) {
    let best = { rescued: 0, helpers: 0 };
    const assignments = [];
    const occupied = new Set();

    function visit(index, rescued, helpers) {
      if (index === preferences.length) {
        // Follow each assignment until it returns to its original holder.
        for (const start of clinic.keys()) {
          let next = assignments[start];
          for (let step = 1; step < maxCycle && next !== start; step++) next = assignments[next];
          if (next !== start) return;
        }
        if (rescued > best.rescued || (rescued === best.rescued && helpers < best.helpers)) best = { rescued, helpers };
        return;
      }

      const row = preferences[index];
      for (const destination of [row.slotId, ...row.acceptableSlotIds]) {
        if (occupied.has(destination)) continue;
        const moved = destination !== row.slotId;
        assignments[index] = destination - 1;
        occupied.add(destination);
        visit(index + 1, rescued + Number(moved && row.kind === "needs-move"), helpers + Number(moved && row.kind === "can-help"));
        occupied.delete(destination);
      }
    }

    visit(0, 0, 0);
    return best;
  }

  for (let run = 0; run < 100; run++) {
    const preferences = clinic.map(slot => preference(slot.alias,
      clinic.filter(destination => destination.id !== slot.id && coin()).map(destination => destination.alias).join(""),
      coin() ? "needs-move" : "can-help"));
    const result = findRecoveryPlan(clinic, preferences, { chainTime });
    for (const [plan, size] of [[result.optimal, 3], [result.pairOnly, 2]]) {
      assert.deepEqual({ rescued: plan.rescued, helpers: plan.helpers }, exhaustive(preferences, size));
    }
    const edges = new Set(preferences.flatMap(row => row.acceptableSlotIds.filter(() => coin()).map(id => `${row.slotId}>${id}`)));
    const filtered = preferences.map(row => ({ ...row, acceptableSlotIds: row.acceptableSlotIds.filter(id => edges.has(`${row.slotId}>${id}`)) }));
    const checked = findRecoveryPlan(clinic, preferences, { chainTime, maxCycleSize: 4,
      canMove: (from, to) => edges.has(`${from.id}>${to.id}`) });
    for (const [plan, size] of [[checked.optimal, 4], [checked.pairOnly, 2]]) {
      assert.deepEqual({ rescued: plan.rescued, helpers: plan.helpers }, exhaustive(filtered, size));
    }
  }
});
