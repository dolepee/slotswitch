import type { Reservation } from "./chain.ts";
import type { RecoveryPreference } from "./recovery.ts";
import { addressPattern } from "./wallet.ts";

export type BookingRef = { slotId: number; slotRevision: number; holder: string };
export type SavedAvailability = RecoveryPreference & { origin?: "organizer" | "reply" | "handoff" };
type Answer = { preference: RecoveryPreference; destinations: BookingRef[] };

export type AvailabilityHandoff = { format: "slotswitch-availability"; version: 1; realm: string; clinicId: number; answers: Answer[] };

export const maxHandoffBytes = 32768;
const isId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
export const refFor = (slot: Reservation): BookingRef => ({ slotId: slot.id, slotRevision: slot.revision, holder: slot.holder });
export const isCurrent = (ref: BookingRef, slot: Reservation) => ref.slotId === slot.id && ref.slotRevision === slot.revision && ref.holder === slot.holder;

export function isBookingRef(value: unknown): value is BookingRef {
  if (typeof value !== "object" || !value) return false;
  const ref = value as Partial<BookingRef>;
  return isId(ref.slotId) && isId(ref.slotRevision) && typeof ref.holder === "string" && addressPattern.test(ref.holder);
}

export function isPreference(value: unknown): value is RecoveryPreference {
  if (!isBookingRef(value)) return false;
  const entry = value as Partial<RecoveryPreference>;
  return (entry.kind === "needs-move" || entry.kind === "can-help") && Array.isArray(entry.acceptableSlotIds) &&
    entry.acceptableSlotIds.length <= 11 && entry.acceptableSlotIds.every(id => isId(id) && id !== value.slotId) &&
    new Set(entry.acceptableSlotIds).size === entry.acceptableSlotIds.length;
}

export function makeHandoff(realm: string, clinicId: number, roster: Reservation[], preferences: readonly RecoveryPreference[]): AvailabilityHandoff {
  const answers = preferences.flatMap(entry => {
    if (!roster.some(slot => isCurrent(entry, slot))) return [];
    const destinations = roster.filter(slot => entry.acceptableSlotIds.includes(slot.id)).map(refFor);
    const preference = { slotId: entry.slotId, slotRevision: entry.slotRevision, holder: entry.holder, kind: entry.kind,
      acceptableSlotIds: destinations.map(ref => ref.slotId) };
    return [{ preference, destinations }];
  });
  return { format: "slotswitch-availability", version: 1, realm, clinicId, answers };
}

export function readHandoff(text: string, realm: string, clinicId: number): AvailabilityHandoff {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object") throw new Error("Choose a SlotSwitch availability file.");
  const file = value as Partial<AvailabilityHandoff>;
  if (file.format !== "slotswitch-availability" || file.version !== 1) throw new Error("Choose a SlotSwitch availability file.");
  if (file.realm !== realm || file.clinicId !== clinicId) throw new Error("This availability file belongs to a different clinic or version.");
  if (!Array.isArray(file.answers) || !file.answers.length || file.answers.length > 12 ||
      !file.answers.every(row => row && isPreference(row.preference) && Array.isArray(row.destinations) &&
        row.destinations.length === row.preference.acceptableSlotIds.length && row.destinations.every(isBookingRef) &&
        row.destinations.every((ref, index) => ref.slotId === row.preference.acceptableSlotIds[index])) ||
      new Set(file.answers.map(row => row.preference.slotId)).size !== file.answers.length) {
    throw new Error("The availability file contains invalid answers.");
  }
  return { format: file.format, version: file.version, realm, clinicId, answers: file.answers };
}

export function reviewHandoff(file: AvailabilityHandoff, roster: Reservation[]) {
  const answers = file.answers.filter(({ preference, destinations }) =>
    roster.some(slot => isCurrent(preference, slot)) && destinations.every(ref => roster.some(slot => isCurrent(ref, slot))));
  return { answers: answers.map(({ preference }) => preference), stale: file.answers.length - answers.length };
}

export function answerKey(answer: RecoveryPreference) {
  return JSON.stringify([answer.holder, answer.slotId, answer.slotRevision, answer.kind, [...answer.acceptableSlotIds].sort((a, b) => a - b)]);
}

export function handoffChanges(answers: readonly RecoveryPreference[], saved: readonly SavedAvailability[]) {
  return answers.flatMap(answer => {
    const previous = saved.find(entry => entry.slotId === answer.slotId);
    return previous && answerKey(previous) === answerKey(answer) ? [] : [{ answer, previous }];
  });
}

export function mergeHandoff(answers: readonly RecoveryPreference[], saved: SavedAvailability[], reviewedReplacements: ReadonlyMap<number, string>) {
  const incoming = handoffChanges(answers, saved).filter(({ answer, previous }) =>
    !previous || reviewedReplacements.get(answer.slotId) === answerKey(previous))
    .map(({ answer }): SavedAvailability => ({ ...answer, origin: "handoff" }));
  return { answers: [...saved.filter(entry => !incoming.some(answer => answer.slotId === entry.slotId)), ...incoming], added: incoming.length };
}
