import type { Clinic, Proposal, RecoverySchedule, Reservation } from "./chain.ts";
import { isCurrent, refFor } from "./Recovery.handoff.ts";
import { findRecoveryPlan } from "./recovery.ts";
import type { RecoveryPreference } from "./recovery.ts";

export type BackupSnapshot = RecoverySchedule & { proposals: Proposal[] };
export type BackupResult = { state: "unavailable" | "choose" | "draft" | "ready"; choices: Reservation[];
  cycles: ReturnType<typeof findRecoveryPlan>["optimal"]["cycles"]; rescued: number; remaining: Reservation[] };

export function canConsiderBackup(clinic: Clinic, proposal: Proposal, chainTime: number) {
  return clinic.accepted && chainTime < clinic.cutoff && proposal.clinic === clinic.id && proposal.moves.length >= 2 &&
    ["open", "blocked", "expired", "stale"].includes(proposal.state);
}

function proposalPin(p: Proposal) {
  return JSON.stringify([p.clinic, p.id, p.expiry, p.moves.map(m => [m.holder, refFor(m.gives), refFor(m.receives)])]);
}

export function canResumeBackup(clinic: Clinic, current: Proposal, chainTime: number, original: Proposal) {
  if (current.id !== original.id || current.clinic !== original.clinic || current.clinic !== clinic.id) return false;
  // V5 deletes the proposal on withdrawal and never reuses its ID. A missing ID
  // alone proves nothing: require the original exact proposal captured from Onyx in this tab.
  if (current.state === "closed" && !current.moves.length) return canConsiderBackup(clinic, original, chainTime);
  return canConsiderBackup(clinic, current, chainTime) && proposalPin(current) === proposalPin(original);
}

/** Planning only. Never treat browser availability, a previous signature, or a reversible conflict as consent. */
export function recoveryBackup(snapshot: BackupSnapshot, proposalId: number, excluded: string, preferences: readonly RecoveryPreference[], original?: Proposal): BackupResult {
  const { clinic, roster, chainTime, conflicts, proposals } = snapshot;
  const proposal = proposals.find(p => p.id === proposalId);
  const empty = { cycles: [], rescued: 0, remaining: [] };
  if (!proposal || !(original ? canResumeBackup(clinic, proposal, chainTime, original) : canConsiderBackup(clinic, proposal, chainTime))) {
    return { state: "unavailable", choices: [], ...empty };
  }
  const eligible = roster.filter(slot => slot.active && slot.holder && slot.start > chainTime + 1);
  const originals = (proposal.state === "closed" && original ? original : proposal).moves.map(move => move.gives);
  // Even an elapsed or replaced original appointment can be the reason for a backup.
  // Exclusion applies to that holder, never to a new holder of the old slot.
  const choices = originals;
  const excludedBooking = originals.find(slot => slot.holder === excluded);
  if (!excludedBooking) return { state: "choose", choices, ...empty };

  const others = proposals.filter(p => p.id !== proposalId && (p.state === "open" || p.state === "blocked"));
  const otherRefs = others.flatMap(p => p.moves.map(move => refFor(move.gives)));
  const reserved = new Set(eligible.filter(slot => otherRefs.some(ref => isCurrent(ref, slot))).map(slot => slot.id));
  const remaining = eligible.filter(slot => slot.holder !== excluded && originals.some(old => isCurrent(refFor(old), slot)) &&
    preferences.some(pref => pref.kind === "needs-move" && isCurrent(pref, slot)));
  const targetIds = new Set(remaining.map(slot => slot.id));
  const scoped = preferences.filter(pref => pref.holder !== excluded &&
    (pref.kind === "can-help" || targetIds.has(pref.slotId)));
  const denied = new Set(conflicts.map(e => `${e.fromId}:${e.fromRevision}>${e.toId}:${e.toRevision}`));
  const plan = findRecoveryPlan(eligible, scoped, {
    chainTime, maxCycleSize: 4,
    excludedSlotIds: eligible.filter(slot => slot.holder === excluded || reserved.has(slot.id)).map(slot => slot.id),
    canMove: (from, to) => !denied.has(`${from.id}:${from.revision}>${to.id}:${to.revision}`),
  }).optimal;
  const moved = new Set(plan.cycles.flatMap(cycle => cycle.slots.map(slot => slot.id)));
  const terminal = proposal.state === "closed" || proposal.state === "stale" || (proposal.state === "expired" && proposal.expiry > 0 && chainTime >= proposal.expiry);
  return { state: terminal ? "ready" : "draft", choices, cycles: plan.cycles, rescued: plan.rescued,
    remaining: remaining.filter(slot => !moved.has(slot.id)) };
}
