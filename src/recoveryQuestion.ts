import type { Reservation } from "./chain.ts";
import { findRecoveryPlan } from "./recovery.ts";
import type { RecoveryOptions, RecoveryPreference } from "./recovery.ts";

type Options = RecoveryOptions & { fresh: boolean; cutoff: number };
export type AvailabilityQuestion = {
  team: Reservation;
  time: Reservation;
  current: number;
  possible: number;
};

// A missing answer is not consent. Model a flexible team solely to measure
// gains for already recorded requests. Never add the modelled answer to a plan.
export function nextAvailabilityQuestion(
  roster: readonly Reservation[], answers: readonly RecoveryPreference[], options: Options,
): AvailabilityQuestion | undefined {
  if (!options.fresh || !options.canMove || options.chainTime >= options.cutoff || roster.length > 12) return;
  const excluded = new Set(options.excludedSlotIds);
  const eligible = roster.filter(s => s.active && s.holder && !excluded.has(s.id) && s.start > options.chainTime + 1);
  const current = findRecoveryPlan(eligible, answers, options);
  if (!current.unresolved.length) return;
  const recordedRequests = current.optimal.rescued + current.unresolved.length;
  // Even a stale saved answer inhibits this suggestion: it may have been a no.
  const answeredOrChanged = new Set(answers.map(a => a.slotId));
  const destinations = new Set<number>();
  for (const answer of answers) {
    if (eligible.some(s => s.id === answer.slotId && s.holder === answer.holder && s.revision === answer.slotRevision))
      for (const id of answer.acceptableSlotIds) destinations.add(id);
  }
  let best: AvailabilityQuestion | undefined;
  let bestHelpers = Infinity;
  for (const team of eligible) {
    if (answeredOrChanged.has(team.id) || !destinations.has(team.id)) continue;
    for (const time of eligible) {
      if (team.id === time.id || !answeredOrChanged.has(time.id) || !options.canMove(team, time)) continue;
      const alternative = findRecoveryPlan(eligible, [...answers, {
        slotId: team.id, slotRevision: team.revision, holder: team.holder, kind: "can-help", acceptableSlotIds: [time.id],
      }], options).optimal;
      const possible = alternative.rescued;
      if (possible !== recordedRequests) continue;
      if (!best || possible > best.possible || (possible === best.possible &&
        (alternative.helpers < bestHelpers || (alternative.helpers === bestHelpers &&
          (team.id < best.team.id || (team.id === best.team.id && time.id < best.time.id)))))) {
        best = { team, time, current: current.optimal.rescued, possible };
        bestHelpers = alternative.helpers;
      }
    }
  }
  return best;
}
