import type { Reservation } from "./chain.ts";
import type { RecoveryPreference } from "./recovery.ts";

// A coordinator can assign any compatible destination, including exchanges
// longer than the signed planner supports. Every slot still has one holder.
export function coordinatorMatches(roster: readonly Reservation[], preferences: readonly RecoveryPreference[]) {
  const weight = roster.length + 1;
  const eligible = roster.map(slot => {
    const entry = preferences.find(item => item.slotId === slot.id && item.holder === slot.holder &&
      item.slotRevision === slot.revision);
    return {
      alternatives: new Set(entry?.acceptableSlotIds),
      score: entry?.kind === "needs-move" ? weight - 1 : -1,
    };
  });
  const memo = new Map<number, number>();

  function assign(index: number, used: number): number {
    if (index === roster.length) return 0;
    const saved = memo.get(used);
    if (saved !== undefined) return saved;
    let best = -Infinity;
    const { alternatives, score } = eligible[index];
    for (const [destination, slot] of roster.entries()) {
      const flag = 1 << destination;
      if (used & flag || (destination !== index && !alternatives.has(slot.id))) continue;
      const next = assign(index + 1, used | flag);
      best = Math.max(best, next + (destination === index ? 0 : score));
    }
    memo.set(used, best);
    return best;
  }

  return Math.ceil(assign(0, 0) / weight);
}
