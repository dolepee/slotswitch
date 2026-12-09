import type { Reservation } from "./chain.ts";
import type { RecoveryPreference } from "./recovery.ts";

export type RecomputeInputs = { roster: Reservation[]; preferences: RecoveryPreference[]; chainTime: number; maxCycleSize?: 2 | 3 | 4 };
type Score = { rescued: number; helpers: number };
const better = (a: Score, b: Score) => a.rescued > b.rescued || (a.rescued === b.rescued && a.helpers < b.helpers);
const zero = { rescued: 0, helpers: 0 };

// Independent, bounded verifier for explicitly supplied replay inputs.
// It matches the stated objective, not the planner's tie-breaking order.
export function recompute({ roster, preferences, chainTime, maxCycleSize = 4 }: RecomputeInputs, after?: readonly Pick<Reservation, "id" | "holder">[]) {
  if (!Array.isArray(roster) || !Array.isArray(preferences) || !Number.isSafeInteger(chainTime) || ![2,3,4].includes(maxCycleSize)) throw new Error("Invalid replay input");
  if (new Set(roster.map(s => s.id)).size !== roster.length || new Set(preferences.map(p => p.slotId)).size !== preferences.length) throw new Error("Duplicate booking or availability entry");
  const slots = new Map(roster.filter(s => s.active && s.holder && s.start > chainTime + 1).map(s => [s.id, s]));
  const answers = new Map(preferences.filter(p => {
    const slot = slots.get(p.slotId);
    return slot && slot.holder === p.holder && slot.revision === p.slotRevision && (p.kind === "needs-move" || p.kind === "can-help");
  }).map(p => [p.slotId, p]));
  const ids = [...answers.keys()].sort((a,b) => a-b);
  if (ids.length > 16) throw new Error("Replay check supports at most 16 eligible availability entries");
  const holders = new Map(ids.map(id => [slots.get(id)!.holder, id]));
  if (holders.size !== ids.length) throw new Error("Replay requires one booking per participating holder");
  const bit = new Map(ids.map((id, i) => [id, 1 << i]));
  const edges = new Map(ids.map(id => [id, [...new Set(answers.get(id)!.acceptableSlotIds)].filter(to => to !== id && bit.has(to))]));
  const score = (path: number[]): Score => {
    const rescued = path.filter(id => answers.get(id)!.kind === "needs-move").length;
    return { rescued, helpers: path.length - rescued };
  };
  const byFirst = new Map(ids.map(id => [id, new Map<number, Score>()]));
  for (const start of ids) {
    function walk(path: number[]) {
      const next = edges.get(path[path.length - 1])!;
      if (path.length > 1 && next.includes(start)) {
        const points = score(path);
        if (points.rescued) byFirst.get(start)!.set(path.reduce((mask, id) => mask | bit.get(id)!, 0), points);
      }
      if (path.length < maxCycleSize) for (const id of next) if (id > start && !path.includes(id)) walk([...path, id]);
    }
    walk([start]);
  }
  const memo = new Map<number, Score>([[0, zero]]);
  function solve(free: number): Score {
    const cached = memo.get(free);
    if (cached) return cached;
    const first = free & -free;
    const id = ids[31 - Math.clz32(first)];
    let best = solve(free ^ first);
    for (const [mask, points] of byFirst.get(id)!) if ((mask & free) === mask) {
      const rest = solve(free ^ mask);
      const total = { rescued: points.rescued + rest.rescued, helpers: points.helpers + rest.helpers };
      if (better(total, best)) best = total;
    }
    memo.set(free, best);
    return best;
  }
  const optimum = solve((1 << ids.length) - 1);
  if (after === undefined) return { optimum, allocationOptimal: undefined };
  const successors = new Map<number, number>();
  const destinations = new Set<number>();
  for (const { id, holder } of after) {
    const source = holders.get(holder);
    if (source === undefined || successors.has(source) || destinations.has(id) || !edges.get(source)!.includes(id)) return { optimum, allocationOptimal: false };
    successors.set(source, id);
    destinations.add(id);
  }
  const seen = new Set<number>();
  for (const source of successors.keys()) {
    if (seen.has(source)) continue;
    const path: number[] = [];
    let current: number | undefined = source;
    while (current !== undefined && !seen.has(current)) {
      seen.add(current);
      path.push(current);
      current = successors.get(current);
    }
    if (current !== source || path.length < 2 || path.length > maxCycleSize || !score(path).rescued) return { optimum, allocationOptimal: false };
  }
  const actual = score([...successors.keys()]);
  return { optimum, allocationOptimal: actual.rescued === optimum.rescued && actual.helpers === optimum.helpers };
}
