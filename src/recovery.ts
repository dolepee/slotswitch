import type { Reservation } from "./chain.ts";

export type RecoveryPreference = {
  slotId: number;
  slotRevision: number;
  holder: string;
  kind: "needs-move" | "can-help";
  acceptableSlotIds: readonly number[];
};

export type RecoveryOptions = {
  chainTime: number;
  excludedSlotIds?: readonly number[];
  maxCycleSize?: 3 | 4;
  canMove?: (from: Reservation, to: Reservation) => boolean;
};

export type RecoveryCycle = {
  /** The holder of each slot moves to the following slot, wrapping at the end. */
  slots: Reservation[];
  rescued: number;
  helpers: number;
};

export type RecoveryPlan = { cycles: RecoveryCycle[]; rescued: number; helpers: number };
export type RecoveryResult = { optimal: RecoveryPlan; pairOnly: RecoveryPlan; unresolved: Reservation[] };

type Candidate = { mask: number; cycle: RecoveryCycle };

// A clinic admits at most 12 members.
const maxMembers = 12;

function betterPlan(candidate: RecoveryPlan, current: RecoveryPlan) {
  return candidate.rescued > current.rescued ||
    (candidate.rescued === current.rescued && candidate.helpers < current.helpers);
}

function choosePlan(candidates: readonly Candidate[][], pairsOnly: boolean): RecoveryPlan {
  const memo = new Map<number, RecoveryPlan>([[0, { cycles: [], rescued: 0, helpers: 0 }]]);

  function solve(available: number): RecoveryPlan {
    const saved = memo.get(available);
    if (saved) return saved;

    const firstBit = available & -available;
    const firstIndex = 31 - Math.clz32(firstBit);
    let best: RecoveryPlan | undefined;
    for (const { cycle, mask } of candidates[firstIndex]) {
      if ((available & mask) !== mask || (pairsOnly && cycle.slots.length > 2)) continue;

      const rest = solve(available ^ mask);
      const plan = {
        cycles: [cycle, ...rest.cycles],
        rescued: cycle.rescued + rest.rescued,
        helpers: cycle.helpers + rest.helpers,
      };
      if (!best || betterPlan(plan, best)) best = plan;
    }

    // Try the lowest slot's cycles first in ascending slot order. This gives
    // a canonical result when two plans rescue and move the same counts.
    const withoutFirst = solve(available ^ firstBit);
    const result = best && !betterPlan(withoutFirst, best) ? best : withoutFirst;
    memo.set(available, result);
    return result;
  }

  return solve((1 << candidates.length) - 1);
}

export function findRecoveryPlan(
  roster: readonly Reservation[], preferences: readonly RecoveryPreference[], options: RecoveryOptions,
): RecoveryResult {
  const excluded = new Set(options.excludedSlotIds);
  const slots = roster.filter(slot => slot.active && slot.holder && slot.start > options.chainTime && !excluded.has(slot.id))
    .sort((a, b) => a.id - b.id);
  if (slots.length > maxMembers) throw new Error(`Recovery supports up to ${maxMembers} active bookings.`);

  const currentPreferences = slots.map(slot => {
    const matches = preferences.filter(preference => preference.slotId === slot.id &&
      preference.holder === slot.holder && preference.slotRevision === slot.revision);
    return matches.length === 1 ? matches[0] : undefined;
  });
  const destinations = currentPreferences.map((preference, from) => new Set(slots.flatMap((slot, to) =>
    to !== from && preference?.acceptableSlotIds.includes(slot.id) &&
      (!options.canMove || options.canMove(slots[from], slot)) ? [to] : [])));
  const maxCycleSize = options.maxCycleSize ?? 3;
  const candidates = slots.map((): Candidate[] => []);

  function addCycle(indexes: number[]) {
    const rescued = indexes.filter(index => currentPreferences[index]?.kind === "needs-move").length;
    if (rescued === 0) return;

    const mask = indexes.reduce((value, index) => value | (1 << index), 0);
    candidates[indexes[0]].push({
      mask,
      cycle: { slots: indexes.map(index => slots[index]), rescued, helpers: indexes.length - rescued },
    });
  }

  // Starting each cycle at its smallest slot ID visits canonical rotations once.
  function visit(first: number, path: number[]) {
    const outgoing = destinations[path[path.length - 1]];
    if (path.length >= 2 && outgoing.has(first)) addCycle(path);
    if (path.length === maxCycleSize) return;
    for (const next of outgoing) {
      if (next > first && !path.includes(next)) visit(first, [...path, next]);
    }
  }
  destinations.forEach((_, first) => visit(first, [first]));

  const optimal = choosePlan(candidates, false);
  const pairOnly = choosePlan(candidates, true);
  const matched = new Set(optimal.cycles.flatMap(cycle => cycle.slots.map(slot => slot.id)));
  const unresolved = slots.filter((slot, index) => currentPreferences[index]?.kind === "needs-move" && !matched.has(slot.id));
  return { optimal, pairOnly, unresolved };
}
