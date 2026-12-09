// Organiser rehearsal for a recovery, entirely local.
//
// Nothing here signs a real transaction, reads the network or touches the chain.
// It replays the same planner the product uses (recoveryBackup -> findRecoveryPlan)
// over a disposable clinic, and mirrors the two contract checks that decide whether
// a settlement is allowed: every holder approved, and every appointment is still
// at the revision the plan captured.
//
// Practice signatures are a stand-in, not cryptography: a deterministic tag over
// (plan, holder, refs) so an approval for one plan cannot be replayed into another.

import type { Clinic, Proposal, Reservation } from "./chain.ts";
import type { RecoveryPreference } from "./recovery.ts";
import { recoveryBackup } from "./recoveryBackup.ts";

export type PracticeSlot = Reservation;

const HOUR = 60 * 60;
const T0 = 1_800_000_000; // fixed clock so the rehearsal is deterministic

const addr = (n: number) => "g1practice" + String(n).padStart(3, "0");

export function seedClinic(): { clinic: Clinic; roster: PracticeSlot[]; chainTime: number } {
  const clinic: Clinic = {
    id: 4, issuers: [addr(900), addr(901)], accepted: true, revision: 1,
    start: T0, end: T0 + 12 * 24 * HOUR, cutoff: T0 + 10 * 24 * HOUR,
    teams: [],
  };
  const roster: PracticeSlot[] = Array.from({ length: 12 }, (_, i) => {
    const id = i + 1;
    return {
      id, issuer: clinic.issuers[i % 2], holder: addr(id), alias: "Team " + String.fromCharCode(64 + id),
      start: T0 + (24 + id * 3) * HOUR, revision: 1, active: true,
    };
  });
  clinic.teams = roster.map(s => ({ address: s.holder, alias: s.alias }));
  return { clinic, roster, chainTime: T0 + 2 * HOUR };
}

/** The four-team exchange, with the helper the organiser would have invited. */
export function seedPreferences(): RecoveryPreference[] {
  const at = (slotId: number, acceptableSlotIds: number[]): RecoveryPreference =>
    ({ slotId, slotRevision: 1, holder: addr(slotId), kind: "needs-move", acceptableSlotIds } as RecoveryPreference);
  return [
    at(1, [7]), at(7, [2]), at(2, [10]),
    { slotId: 10, slotRevision: 1, holder: addr(10), kind: "can-help", acceptableSlotIds: [1] } as RecoveryPreference,
  ];
}

export function seedOriginal(roster: PracticeSlot[]): Proposal {
  const cycle = [1, 7, 2, 8];
  return {
    clinic: 4, id: 1, state: "open", expiry: T0 + 6 * HOUR,
    moves: cycle.map((id, i) => ({
      holder: roster[id - 1].holder,
      gives: roster[id - 1],
      receives: roster[cycle[(i + 1) % cycle.length] - 1],
      approved: i !== 3, // three of four approved: the original can still settle
    })),
  };
}

export type PracticeState = {
  clinic: Clinic; roster: PracticeSlot[]; chainTime: number;
  preferences: RecoveryPreference[];
  original: Proposal;
  /** The exact exchange as it was captured before withdrawal; the tab pin. */
  pinned: Proposal;
  excluded: string;
  log: { beat: string; detail: string }[];
};

export function startPractice(): PracticeState {
  const { clinic, roster, chainTime } = seedClinic();
  const original = seedOriginal(roster);
  return { clinic, roster, chainTime, preferences: seedPreferences(), original, pinned: original, excluded: roster[7].holder, log: [] };
}

export function practiceSignature(planId: number, holder: string, refs: string[]): string {
  const text = [planId, holder, ...refs].join("|");
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return "practice:" + h.toString(16).padStart(8, "0");
}

/** What the replacement would look like: the existing planner, unchanged. */
export function planBackup(state: PracticeState) {
  // The snapshot carries the current record (a closed tombstone after withdrawal);
  // the pinned copy supplies the moves, exactly as the tab pin does in the product.
  const snapshot = {
    clinic: state.clinic, roster: state.roster, chainTime: state.chainTime, conflicts: [],
    proposals: [state.original],
  };
  return recoveryBackup(snapshot, state.original.id, state.excluded, state.preferences, state.pinned);
}

/** Mirrors the contract: a plan settles only while open, fully approved, and at its captured revisions. */
export function settleRefusal(state: PracticeState, plan: Proposal, approvals: string[]): string | undefined {
  if (plan.state !== "open") return "proposal is " + plan.state;
  for (const move of plan.moves) {
    if (!approvals.includes(move.holder)) return "all holders must approve";
    if (state.roster[move.gives.id - 1].revision !== move.gives.revision ||
        state.roster[move.gives.id - 1].holder !== move.gives.holder) return "proposal is stale";
  }
  return undefined;
}

export function withdrawOriginal(state: PracticeState): PracticeState {
  const closed: Proposal = { clinic: state.original.clinic, id: state.original.id, state: "closed", expiry: state.original.expiry, moves: [] };
  return { ...state, original: closed, pinned: state.pinned, log: [...state.log, { beat: "withdraw", detail: "Original plan #1 withdrawn; the chain keeps a closed record with no moves." }] };
}

/** Fresh approvals for the replacement: nothing carries over from the original. */
export function approveReplacement(state: PracticeState, cycle: Reservation[]) {
  const refs = cycle.map(s => `${s.id}:${s.revision}`);
  return cycle.map(s => ({ holder: s.holder, signature: practiceSignature(2, s.holder, refs) }));
}

export function settlePractice(state: PracticeState, cycle: Reservation[], approvals: { holder: string; signature: string }[]) {
  const ready = planBackup(state);
  const exact = ready.cycles.some(item => item.slots.length === cycle.length && item.slots.every((slot, index) => slot.id === cycle[index]?.id && slot.revision === cycle[index]?.revision && slot.holder === cycle[index]?.holder));
  if (ready.state !== "ready" || !exact) return { settled: false as const, refusal: "replacement is not ready" };
  const refs = cycle.map(s => `${s.id}:${s.revision}`);
  const valid = approvals.filter(a => a.signature === practiceSignature(2, a.holder, refs)).map(a => a.holder);
  const plan: Proposal = {
    clinic: state.clinic.id, id: 2, state: "open", expiry: T0 + 11 * HOUR,
    moves: cycle.map((slot, i) => ({ holder: slot.holder, gives: slot, receives: cycle[(i + 1) % cycle.length], approved: true })),
  };
  const refusal = settleRefusal(state, plan, valid);
  if (refusal) return { settled: false as const, refusal };
  const roster = state.roster.map(slot => {
    const index = cycle.findIndex(s => s.id === slot.id);
    if (index === -1) return slot;
    const source = cycle[(index + cycle.length - 1) % cycle.length];
    return { ...slot, holder: source.holder, alias: source.alias, revision: slot.revision + 1 };
  });
  return { settled: true as const, roster, moved: cycle.length, unchanged: roster.length - cycle.length };
}
