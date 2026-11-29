import { answerKey, isCurrent, isPreference } from "./Recovery.handoff.ts";
import type { SavedAvailability } from "./Recovery.handoff.ts";
import type { Reservation } from "./chain.ts";

const maxSavedAnswers = 12;

// A canceled appointment may have left an older answer before its replacement
// in storage. Select current identities before applying the bound, both when
// loading legacy storage and when committing a new answer. Retain changed
// answers for current slots next, so the existing stale-answer notice survives.
export function boundedAvailability(value: unknown, eligible: readonly Reservation[]): SavedAvailability[] {
  if (!Array.isArray(value)) return [];
  const slots = new Map(eligible.map(slot => [slot.id, slot]));
  const current = new Map<number, SavedAvailability>();
  const changed = new Map<number, SavedAvailability>();
  for (const answer of value) {
    if (!isPreference(answer)) continue;
    const slot = slots.get(answer.slotId);
    if (slot && isCurrent(answer, slot)) current.set(answer.slotId, answer);
    else if (slot) changed.set(answer.slotId, answer);
  }
  if (current.size > maxSavedAnswers) throw new Error("The clinic has too many current availability answers.");
  const selected = new Map(current);
  for (const [id, answer] of changed) {
    if (!selected.has(id) && selected.size < maxSavedAnswers) selected.set(id, answer);
  }
  for (const answer of value) {
    if (selected.size >= maxSavedAnswers) break;
    if (isPreference(answer) && !selected.has(answer.slotId)) selected.set(answer.slotId, answer);
  }
  return [...selected.values()];
}

export type AvailabilityEdit = {
  slotId: number;
  reviewed?: SavedAvailability;
  next?: SavedAvailability;
};

export type AvailabilityLocks = {
  request<T>(name: string, callback: () => T): Promise<T>;
};

// Read, merge and write happen inside the callback, under the same clinic lock.
// Without a lock the caller may update its in-memory draft, but must not write
// shared storage. Never retry a callback that already started and then failed.
export async function withAvailabilityLock<T>(key: string, locks: AvailabilityLocks | undefined,
  operation: (shared: boolean) => T): Promise<T> {
  if (!locks) return operation(false);
  let started = false;
  try {
    return await locks.request(key, () => {
      started = true;
      return operation(true);
    });
  } catch (error) {
    if (started) throw error;
    return operation(false);
  }
}

function reviewedKey(answer: SavedAvailability | undefined) {
  return answer ? JSON.stringify([answerKey(answer), answer.origin ?? null]) : undefined;
}

// The caller reads persisted answers immediately before this merge. A tab's
// old list may supply its reviewed answer, but must never replace other teams.
export function applyAvailabilityEdit(saved: readonly SavedAvailability[], edit: AvailabilityEdit): {
  applied: boolean; answers: SavedAvailability[]; current?: SavedAvailability;
} {
  if (edit.next && edit.next.slotId !== edit.slotId) throw new Error("Availability belongs to another appointment.");
  const current = saved.find(answer => answer.slotId === edit.slotId);
  if (reviewedKey(current) !== reviewedKey(edit.reviewed)) {
    return { applied: false, answers: [...saved], current };
  }
  return { applied: true, answers: [
    ...saved.filter(answer => answer.slotId !== edit.slotId), ...(edit.next ? [edit.next] : []),
  ] };
}
