// Independent checks for a settled plan.
//
// These do not trust the planner or the UI: they recompute the rotation that a
// receipt claims, and verify it against the receipt and the current roster.
// A receipt is only valid if every moved slot rotated by exactly one position,
// every revision advanced by one, and no slot changed again afterwards.

import type { Proposal, Receipt, Reservation } from "./chain.ts";

export type Check = { ok: boolean; errors: string[] };

export function checkReceipt(roster: readonly Reservation[], receipt: Receipt, proposal: Proposal): Check {
  const errors: string[] = [];
  const before = receipt.before, after = receipt.after;
  if (receipt.clinic !== proposal.clinic || receipt.proposal !== proposal.id) errors.push("receipt does not match the requested exchange");
  if (before.length !== after.length) errors.push("receipt before/after differ in length");
  if (before.length < 2 || before.length > 4) errors.push("a plan moves two to four bookings, got " + before.length);
  if (new Set(before.map(s => s.id)).size !== before.length) errors.push("receipt repeats a slot");

  for (let i = 0; i < before.length; i++) {
    const moved = after[i], source = before[(i + before.length - 1) % before.length];
    if (!moved) continue;
    if (moved.id !== before[i].id) errors.push("slot " + before[i].id + " changed identity");
    if (moved.revision !== before[i].revision + 1) errors.push("slot " + before[i].id + " revision did not advance by one");
    if (moved.holder !== source.holder) errors.push("slot " + before[i].id + " did not receive the previous holder");
    if (moved.alias !== source.alias || moved.active !== before[i].active) errors.push("slot " + before[i].id + " changed booking details");
    const approval = proposal.moves[i];
    if (!approval || approval.holder !== before[i].holder || approval.gives.id !== before[i].id ||
      approval.gives.revision !== before[i].revision || approval.gives.holder !== before[i].holder ||
      approval.receives.id !== before[(i + 1) % before.length].id || approval.receives.holder !== before[i].holder ||
      approval.receives.revision !== before[(i + 1) % before.length].revision + 1) errors.push("slot " + before[i].id + " does not match its approved move");
    if (moved.issuer !== before[i].issuer) errors.push("slot " + before[i].id + " changed issuer");
    if (moved.start !== before[i].start) errors.push("slot " + before[i].id + " changed start time");
  }

  if (proposal.state !== "settled") errors.push("proposal state is " + proposal.state);
  if (proposal.moves.length !== before.length) errors.push("proposal covers " + proposal.moves.length + " moves, receipt " + before.length);
  if (proposal.moves.some(m => !m.approved)) errors.push("not every holder approved");

  // Nothing moved again since settlement, and the receipt still describes the live roster.
  for (const settled of after) {
    const live = roster.find(s => s.id === settled.id);
    if (!live) { errors.push("slot " + settled.id + " missing from roster"); continue; }
    if (live.revision !== settled.revision) errors.push("slot " + settled.id + " moved again after settlement");
    if (live.holder !== settled.holder) errors.push("slot " + settled.id + " holder differs from the receipt");
  }
  const moved = new Set(before.map(s => s.id));
  const untouched = roster.filter(s => !moved.has(s.id));
  if (untouched.length + moved.size !== roster.length) errors.push("roster accounting does not add up");
  return { ok: errors.length === 0, errors };
}

/** Compare an independently computed allocation with what the chain settled. */
export function compareAllocation(expected: readonly Pick<Reservation, "id" | "holder">[], receipt: Receipt): Check {
  const errors: string[] = [];
  const got = new Map(receipt.after.map(s => [s.id, s.holder]));
  if (!Array.isArray(expected) || expected.some(s => !s || !Number.isSafeInteger(s.id) || s.id < 1 || typeof s.holder !== "string" || !s.holder)) return { ok: false, errors: ["expected allocation must list slot IDs and holders"] };
  if (new Set(expected.map(s => s.id)).size !== expected.length) errors.push("expected allocation repeats a slot");
  for (const slot of expected) if (got.get(slot.id) !== slot.holder) errors.push("slot " + slot.id + " expected " + slot.holder + ", got " + got.get(slot.id));
  if (expected.length !== receipt.after.length) errors.push("expected " + expected.length + " moves, receipt has " + receipt.after.length);
  return { ok: errors.length === 0, errors };
}
