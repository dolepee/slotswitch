import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import { NETWORK, REALM, deadlineTime, hasRecoveryWorkspace, localTime, readClinic, readProposal, readRecoverySchedule, readRecoveryView, readRoster, readTip } from "./chain.ts";
import type { Clinic, Proposal, Reservation } from "./chain.ts";
import { clinicHref, clinicLabel, proposalHref } from "./routes.ts";
import { findRecoveryPlan } from "./recovery.ts";
import { nextAvailabilityQuestion } from "./recoveryQuestion.ts";
import type { RecoveryCycle, RecoveryPreference } from "./recovery.ts";
import { answerKey, handoffChanges, isBookingRef, isCurrent, isPreference, makeHandoff, maxHandoffBytes, mergeHandoff, readHandoff, refFor, reviewHandoff } from "./Recovery.handoff.ts";
import type { AvailabilityHandoff, BookingRef, SavedAvailability } from "./Recovery.handoff.ts";
import { applyAvailabilityEdit, boundedAvailability, withAvailabilityLock } from "./Recovery.availability.ts";
import type { AvailabilityEdit } from "./Recovery.availability.ts";
import { maxStatusProposals, readStatusLink, readTrackedExchanges, recoveryHandoffHref, recoveryStatusHref, recoveryTrackingKey, saveTrackedExchanges } from "./Recovery.status.ts";
import { ShareLink } from "./Recovery.ShareLink.tsx";
import { recoveryBackup } from "./recoveryBackup.ts";
import type { BackupSnapshot } from "./recoveryBackup.ts";
import { RecoveryStatus } from "./RecoveryStatus.tsx";
import { RecoveryTeamSummary, RecoveryWorkspace } from "./RecoveryWorkspace.tsx";
import { lastProposal, type Wallet } from "./wallet.ts";
import "./recovery.css";

type RecoveryLink = { request: BookingRef } | { response: RecoveryPreference } | { plan: BookingRef[] } | { status: number[] } | { track: number };
type RecoveryData = { clinic: Clinic; roster: Reservation[]; chainTime: number; realm: string; conflicts?: ReadonlySet<string> };

const plannerHref = (clinic: number, realm: string) => clinicHref(clinic, realm) + "/recovery";
const storageKey = (clinic: number, realm: string) => `slotswitch-availability:${realm}:${clinic}`;
const maxCycleSize = (realm: string): 3 | 4 => hasRecoveryWorkspace(realm) ? 4 : 3;
const proposedOpener = (plan: readonly BookingRef[]) => plan.reduce((first, ref) => ref.slotId < first.slotId ? ref : first);
const edgeKey = (fromId: number, fromRevision: number, toId: number, toRevision: number) =>
  `${fromId}:${fromRevision}>${toId}:${toRevision}`;
const hasConflict = (data: RecoveryData, from: Reservation, to: Reservation) =>
  data.conflicts?.has(edgeKey(from.id, from.revision, to.id, to.revision)) === true;
const calendarChecked = (data: RecoveryData) => !hasRecoveryWorkspace(data.realm) || data.conflicts !== undefined;

function readLink(clinic: number, realm: string): RecoveryLink | null | undefined {
  if (!location.hash) return;
  try {
    const fields = new URLSearchParams(location.hash.slice(1));
    if (fields.size !== 1) return null;
    const [key, raw] = [...fields][0];
    if (raw.length > 1024) return null;
    const value = JSON.parse(raw);
    if (key === "status" || key === "track") {
      const ids = readStatusLink(value, clinic, realm);
      if (!ids) return null;
      if (key === "status") return { status: ids };
      return ids.length === 1 ? { track: ids[0] } : null;
    }
    const { clinicId, payload, realm: linkRealm = REALM } = value;
    if (clinicId !== clinic || linkRealm !== realm) return null;
    if (key === "request" && isBookingRef(payload)) return { request: payload };
    if (key === "response" && isPreference(payload)) return { response: payload };
    if (key === "plan" && Array.isArray(payload) && payload.length >= 2 && payload.length <= maxCycleSize(realm) && payload.every(isBookingRef) &&
        new Set(payload.map(ref => ref.slotId)).size === payload.length && new Set(payload.map(ref => ref.holder)).size === payload.length) {
      return { plan: payload };
    }
  } catch { /* An incomplete or invalid link has no planning authority. */ }
  return null;
}

function storedPreferences(clinic: number, realm: string, eligible: Reservation[]): SavedAvailability[] {
  const saved = JSON.parse(localStorage.getItem(storageKey(clinic, realm)) ?? "[]");
  return boundedAvailability(saved, eligible);
}

function readPreferences(clinic: number, realm: string, eligible: Reservation[], fallback: SavedAvailability[] = []): SavedAvailability[] {
  try { return storedPreferences(clinic, realm, eligible); }
  catch { return fallback; }
}

function linkFor(clinicId: number, realm: string, link: RecoveryLink) {
  const [type, payload] = Object.entries(link)[0];
  const url = new URL(plannerHref(clinicId, realm), location.origin);
  url.hash = new URLSearchParams({ [type]: JSON.stringify({ clinicId, realm, payload }) }).toString();
  return url.href;
}

const slotLabel = (clinic: Clinic, slot: Reservation) => `${slot.issuer === clinic.issuers[0] ? "Desk A" : "Desk B"} · ${localTime(slot.start)} WAT`;
function availabilitySummary(clinic: Clinic, eligible: Reservation[], entry: RecoveryPreference) {
  const times = eligible.filter(slot => entry.acceptableSlotIds.includes(slot.id)).map(slot => slotLabel(clinic, slot)).join(", ");
  return `${entry.kind === "needs-move" ? "Needs a move" : "Can help"} · ${times || "No eligible alternatives"}`;
}

function availableSlots({ clinic, roster, chainTime }: Pick<RecoveryData, "clinic" | "roster" | "chainTime">) {
  if (!clinic.accepted || chainTime >= clinic.cutoff) return [];
  return roster.filter(slot => slot.active && slot.holder && slot.start > chainTime + 1)
    .sort((a, b) => a.start - b.start || a.id - b.id);
}

function proposalDeadline(data: RecoveryData, slots: Reservation[]) {
  return Math.min(data.clinic.cutoff, data.chainTime + 86400, ...slots.map(slot => slot.start - 1));
}

function overlappingMoves(data: RecoveryData, slots: Reservation[]) {
  return slots.filter((slot, index) => hasConflict(data, slot, slots[(index + 1) % slots.length]));
}

async function readSchedule(id: number, realm: string): Promise<RecoveryData> {
  if (hasRecoveryWorkspace(realm)) {
    try {
      const { clinic, roster, chainTime, conflicts } = await readRecoverySchedule(id, realm);
      return { clinic, roster, chainTime, realm,
        conflicts: new Set(conflicts.map(edge => edgeKey(edge.fromId, edge.fromRevision, edge.toId, edge.toRevision))) };
    } catch { /* The roster can still be useful for collecting availability while calendar checks are unavailable. */ }
  }
  const [clinic, roster, tip] = await Promise.all([readClinic(id, realm), readRoster(id, realm), readTip()]);
  if (clinic.id !== id) throw new Error("Onyx could not find this clinic.");
  return { clinic, roster, realm, chainTime: tip.time };
}

function AvailabilityForm({ slot, data, initial, onSave }: {
  slot: Reservation; data: RecoveryData; initial?: RecoveryPreference; onSave: (entry: RecoveryPreference) => void;
}) {
  const { clinic } = data;
  const choices = availableSlots(data).filter(candidate => candidate.id !== slot.id);
  const [kind, setKind] = useState<RecoveryPreference["kind"]>(initial?.kind ?? "needs-move");
  const [chosen, setChosen] = useState<number[]>([...(initial?.acceptableSlotIds ?? [])]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave({ ...refFor(slot), kind, acceptableSlotIds: choices.filter(choice => chosen.includes(choice.id)).map(choice => choice.id) });
  }

  return <form className="form recovery-form" onSubmit={submit}>
    <fieldset className="choice">
      <legend>Can {slot.alias} keep this appointment?</legend>
      <label><input type="radio" name="availability" checked={kind === "needs-move"} onChange={() => setKind("needs-move")} /> Needs a move</label>
      <label><input type="radio" name="availability" checked={kind === "can-help"} onChange={() => setKind("can-help")} /> Can help</label>
    </fieldset>
    <fieldset className="recovery-options">
      <legend>Which other appointments work?</legend>
      <p className="muted">Choose every time the team can take. Leave all unchecked if none works.</p>
      <div className="recovery-option-list">
        {choices.map(choice => <label key={choice.id}>
          <input type="checkbox" checked={chosen.includes(choice.id)} onChange={event => {
            const checked = event.currentTarget.checked;
            setChosen(previous => checked ? [...previous, choice.id] : previous.filter(id => id !== choice.id));
          }} />
          <span><strong>{slotLabel(clinic, choice)}</strong><small>Currently {choice.alias}</small>
            {hasConflict(data, slot, choice) && <small className="recovery-conflict">Another booking overlaps</small>}</span>
        </label>)}
      </div>
    </fieldset>
    <button className="button primary">Save availability</button>
  </form>;
}

function ExchangeSteps({ slots, clinic }: { slots: Reservation[]; clinic: Clinic }) {
  return <ol className="recovery-moves" aria-label="Proposed booking changes">
    {slots.map((slot, index) => <li key={slot.id}>
      <strong>{slot.alias}</strong>
      <span>{slotLabel(clinic, slot)} <span aria-label="to">→</span> <b>{slotLabel(clinic, slots[(index + 1) % slots.length])}</b></span>
    </li>)}
  </ol>;
}

function HandoffPanel({ data, eligible, saved, hasFreshRead, onImport }: {
  data: RecoveryData; eligible: Reservation[]; saved: SavedAvailability[]; hasFreshRead: boolean;
  onImport: (answers: RecoveryPreference[], reviewedReplacements: ReadonlyMap<number, string>) => Promise<number>;
}) {
  const { clinic, realm } = data;
  const [file, setFile] = useState<AvailabilityHandoff>();
  const [reading, setReading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [replacements, setReplacements] = useState(new Map<number, string>());
  const review = file && reviewHandoff(file, eligible);
  const changes = review ? handoffChanges(review.answers, saved) : [];
  const count = changes.filter(({ answer, previous }) => !previous || replacements.get(answer.slotId) === answerKey(previous)).length;
  const canExport = saved.some(answer => eligible.some(slot => isCurrent(answer, slot)));

  function download() {
    const handoff = makeHandoff(realm, clinic.id, eligible, saved);
    const url = URL.createObjectURL(new Blob([JSON.stringify(handoff) + "\n"], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `slotswitch-clinic-${clinic.id}-availability.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function openFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const selected = input.files?.[0];
    input.value = "";
    if (!selected) return;
    setFile(undefined);
    setReplacements(new Map());
    setFeedback("");
    if (selected.size > maxHandoffBytes) {
      setFeedback("This availability file is too large.");
      return;
    }
    setReading(true);
    try { setFile(readHandoff(await selected.text(), realm, clinic.id)); }
    catch (reason) {
      setFeedback(reason instanceof Error && !(reason instanceof SyntaxError) ? reason.message : "Choose a readable SlotSwitch availability file.");
    } finally { setReading(false); }
  }

  async function apply() {
    if (!review || !count || importing || !hasFreshRead) return;
    setImporting(true);
    try {
      const imported = await onImport(review.answers, replacements);
      if (imported < count) {
        setFeedback(imported ? `Imported ${imported}. Review any answers that changed before applying more.` :
          "The saved answers changed. Review them again before applying replacements.");
        setReplacements(new Map());
        return;
      }
      setFile(undefined);
      setReplacements(new Map());
      setFeedback(`Imported ${imported} ${imported === 1 ? "answer" : "answers"}.`);
    } finally { setImporting(false); }
  }

  return <details className="panel recovery-handoff">
    <summary>Hand off availability</summary>
    <p className="muted">Share the file privately with the other desk. Anyone with it can read the selected times. Teams still approve their moves on Onyx.</p>
    <div className="recovery-handoff-controls">
      <button type="button" className="button secondary" onClick={download} disabled={!hasFreshRead || !canExport}>Download availability</button>
      <label>Open handoff file<input type="file" accept=".json,application/json" onChange={openFile} disabled={!hasFreshRead || reading || importing} /></label>
    </div>
    {feedback && <p className="caption" role="status">{feedback}</p>}
    {review && <div className="recovery-handoff-review" aria-labelledby="handoff-review-heading">
      <h3 id="handoff-review-heading">Review incoming answers</h3>
      {review.stale > 0 && <p className="notice" role="status">{review.stale === 1 ? "One answer refers" : `${review.stale} answers refer`} to a changed or elapsed appointment and will be skipped.</p>}
      {!changes.length && <p className="muted">There are no new answers to import.</p>}
      {changes.length > 0 && <ul>
        {changes.map(({ answer, previous }) => {
          const alias = eligible.find(slot => isCurrent(answer, slot))?.alias ?? "Team";
          const key = previous && answerKey(previous);
          return <li key={answer.slotId}>
            <strong>{alias}</strong>
            <dl className="recovery-reply-review">
              {previous && <div><dt>Saved availability</dt><dd>{availabilitySummary(clinic, eligible, previous)}</dd></div>}
              <div><dt>From the handoff file</dt><dd>{availabilitySummary(clinic, eligible, answer)}</dd></div>
            </dl>
            {key && <label className="recovery-handoff-replace">
              <input type="checkbox" checked={replacements.get(answer.slotId) === key}
                onChange={event => {
                  const checked = event.currentTarget.checked;
                  setReplacements(current => {
                    const next = new Map(current);
                    if (checked) next.set(answer.slotId, key);
                    else next.delete(answer.slotId);
                    return next;
                  });
                }} />
              Replace saved availability for {alias}
            </label>}
          </li>;
        })}
      </ul>}
      {changes.length > 0 && <button type="button" className="button primary" onClick={apply} disabled={!hasFreshRead || !count || importing}>
        Import {count} {count === 1 ? "answer" : "answers"}
      </button>}
    </div>}
  </details>;
}

function RecoveryPlanner({ data, hasFreshRead, response, tracked }: {
  data: RecoveryData; hasFreshRead: boolean; response?: RecoveryPreference; tracked: number;
}) {
  const { clinic, realm, chainTime } = data;
  const eligible = availableSlots(data);
  const [preferences, setPreferences] = useState<SavedAvailability[]>(() => readPreferences(clinic.id, realm, eligible));
  const [selected, setSelected] = useState(eligible[0]?.id);
  const [feedback, setFeedback] = useState("");
  const [showRequest, setShowRequest] = useState(false);
  const [sharing, setSharing] = useState<number>();
  const [responseReviewed, setResponseReviewed] = useState(false);
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  const [conflict, setConflict] = useState<AvailabilityEdit>();
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [editorRevision, setEditorRevision] = useState(0);
  const [checkOneAnswer, setCheckOneAnswer] = useState(false);
  const [tabOnly, setTabOnly] = useState(!navigator.locks?.request);
  const answersRef = useRef(preferences);
  const availabilityOperation = useRef(false);
  const tabOnlyRef = useRef(tabOnly);
  const responseSlot = response && eligible.find(slot => isCurrent(response, slot));
  const currentAnswer = responseSlot && preferences.find(entry => isCurrent(entry, responseSlot));
  const editing = eligible.find(slot => slot.id === selected) ?? eligible[0];
  const bySlot = new Map(preferences.map(entry => [entry.slotId, entry]));
  const editingPreference = editing && preferences.find(entry => isCurrent(entry, editing));
  const validPreferences = preferences.filter(entry => eligible.some(slot => isCurrent(entry, slot)));
  const plan = hasFreshRead && calendarChecked(data) ? findRecoveryPlan(eligible, validPreferences, {
    chainTime, maxCycleSize: maxCycleSize(realm), canMove: (from, to) => !hasConflict(data, from, to),
  }) : undefined;
  const conflictCount = data.conflicts && validPreferences.reduce((count, preference) => {
    const from = eligible.find(slot => isCurrent(preference, slot));
    if (!from) return count;
    return count + eligible.filter(to => preference.acceptableSlotIds.includes(to.id) && hasConflict(data, from, to)).length;
  }, 0);
  const requested = validPreferences.filter(entry => entry.kind === "needs-move").length;
  const questionFresh = hasFreshRead && data.conflicts !== undefined && !changedElsewhere && !availabilityBusy;
  const question = checkOneAnswer && questionFresh && plan?.unresolved.length ? nextAvailabilityQuestion(eligible, preferences, {
    chainTime, cutoff: clinic.cutoff, maxCycleSize: maxCycleSize(realm), fresh: questionFresh,
    canMove: (from, to) => !hasConflict(data, from, to),
  }) : undefined;

  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === storageKey(clinic.id, realm) || event.key === null) setChangedElsewhere(true);
    };
    // Notify without replacing the form's initial answer or its unsaved edits.
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [clinic.id, realm]);

  async function modifyAnswers<T>(operation: (saved: SavedAvailability[], commit: (next: SavedAvailability[], text: string) => void) => T) {
    if (availabilityOperation.current) return;
    availabilityOperation.current = true;
    setAvailabilityBusy(true);
    try {
      return await withAvailabilityLock(storageKey(clinic.id, realm), tabOnlyRef.current ? undefined : navigator.locks,
        shared => {
          let persistent = shared;
          let saved = answersRef.current;
          if (persistent) {
            try { saved = storedPreferences(clinic.id, realm, eligible); }
            catch { persistent = false; }
          }
          const commit = (next: SavedAvailability[], text: string) => {
            next = boundedAvailability(next, eligible);
            if (persistent) {
              try { localStorage.setItem(storageKey(clinic.id, realm), JSON.stringify(next)); }
              catch { persistent = false; }
            }
            answersRef.current = next;
            setPreferences(next);
            setChangedElsewhere(false);
            tabOnlyRef.current = !persistent;
            setTabOnly(!persistent);
            setFeedback(text);
          };
          return operation(saved, commit);
        });
    } catch {
      setFeedback("The answer could not be saved. Your current edits are still here.");
    } finally {
      availabilityOperation.current = false;
      setAvailabilityBusy(false);
    }
  }

  function loadSavedAnswers() {
    if (availabilityOperation.current) return;
    const saved = readPreferences(clinic.id, realm, eligible, answersRef.current);
    answersRef.current = saved;
    setPreferences(saved);
    setEditorRevision(value => value + 1);
    setConflict(undefined);
    setChangedElsewhere(false);
    setFeedback("Loaded the latest saved answers.");
  }

  async function changeAnswer(edit: AvailabilityEdit) {
    const slot = eligible.find(candidate => candidate.id === edit.slotId);
    if (!hasFreshRead || !slot || (edit.next && !isCurrent(edit.next, slot))) return;
    await modifyAnswers((saved, commit) => {
      const merged = applyAvailabilityEdit(saved, edit);
      if (!merged.applied) {
        setConflict({ ...edit, reviewed: merged.current });
        setFeedback("");
        return;
      }
      setConflict(undefined);
      commit(merged.answers, `Availability ${edit.next ? "saved" : "cleared"} for ${slot.alias}.`);
      if (edit.next?.origin === "reply" && response && answerKey(edit.next) === answerKey(response)) {
        setSelected(response.slotId);
        setResponseReviewed(true);
        history.replaceState(null, "", plannerHref(clinic.id, realm));
      }
    });
  }

  function save(entry: RecoveryPreference, origin: NonNullable<SavedAvailability["origin"]> = "organizer") {
    const slot = eligible.find(candidate => isCurrent(entry, candidate));
    if (!hasFreshRead || !slot) return;
    void changeAnswer({ slotId: entry.slotId, reviewed: preferences.find(existing => existing.slotId === entry.slotId), next: { ...entry, origin } });
  }

  async function importAnswers(answers: RecoveryPreference[], replacements: ReadonlyMap<number, string>) {
    if (!hasFreshRead) return 0;
    return await modifyAnswers((saved, commit) => {
      const merged = mergeHandoff(answers, saved, replacements);
      if (merged.added) commit(merged.answers, "");
      else { answersRef.current = saved; setPreferences(saved); }
      return merged.added;
    }) ?? 0;
  }

  if (!eligible.length) return <section className="panel">
    <h2>{chainTime >= clinic.cutoff ? "The exchange window has closed" : "No appointments to plan yet"}</h2>
    <p className="muted">Recovery needs future appointments from an accepted clinic.</p>
    <a className="button secondary" href="/example">Try the recovery example</a>
  </section>;

  return <>
    {hasRecoveryWorkspace(realm) && <RecoveryWorkspace recorded={validPreferences.length} eligible={eligible.length}
      matched={plan?.optimal.rescued} requested={requested} tracked={tracked} exchangeOpen />}
    {response && !responseReviewed && <section className="panel recovery-import" aria-labelledby="response-heading">
      <h2 id="response-heading">Review shared availability</h2>
      {responseSlot ? <>
        <p>Unsigned reply for {responseSlot.alias}. Confirm the source and times before using it.</p>
        <dl className="recovery-reply-review">
          {currentAnswer && <div><dt>Saved availability</dt><dd>{availabilitySummary(clinic, eligible, currentAnswer)}</dd></div>}
          <div><dt>Shared reply</dt><dd>{availabilitySummary(clinic, eligible, response)}</dd></div>
        </dl>
        <button type="button" className="button primary" disabled={!hasFreshRead || availabilityBusy}
          onClick={() => save(response, "reply")}>{currentAnswer ? "Replace saved availability" : "Use this reply"}</button>
      </> : <p className="muted">That team’s appointment changed after the link was made. Ask for availability against the current appointment.</p>}
    </section>}
    {tabOnly && <p className="notice" role="status">Availability changes are kept in this tab only because shared browser storage could not be coordinated. Download availability before closing this tab.</p>}
    {changedElsewhere && <section className="notice recovery-calendar-status" role="status">
      <span>Saved availability changed in another tab. Your current edits are still here. Loading saved answers replaces those edits.</span>
      <button type="button" className="button secondary" disabled={availabilityBusy} onClick={loadSavedAnswers}>Load saved answers</button>
    </section>}
    {conflict && <section className="panel recovery-import" aria-labelledby="availability-conflict-heading">
      <h2 id="availability-conflict-heading">Review the changed answer</h2>
      <p>Availability for {eligible.find(slot => slot.id === conflict.slotId)?.alias || "this team"} changed in another tab. Your attempted change has not been saved.</p>
      <dl className="recovery-reply-review">
        <div><dt>Latest saved answer</dt><dd>{conflict.reviewed ? availabilitySummary(clinic, eligible, conflict.reviewed) : "No saved answer"}</dd></div>
        <div><dt>Your attempted change</dt><dd>{conflict.next ? availabilitySummary(clinic, eligible, conflict.next) : "Clear the saved answer"}</dd></div>
      </dl>
      <div className="button-row">
        <button type="button" className="button primary" disabled={!hasFreshRead || availabilityBusy} onClick={() => changeAnswer(conflict)}>
          {conflict.next ? "Save my reviewed answer" : "Clear the reviewed answer"}
        </button>
        <button type="button" className="button secondary" disabled={availabilityBusy} onClick={loadSavedAnswers}>Keep latest saved answers</button>
      </div>
    </section>}
    <div className="recovery-workspace" id="recovery-availability" tabIndex={-1}>
      <section className="panel recovery-roster" aria-labelledby="recovery-roster-title">
        <div className="panel-heading"><h2 id="recovery-roster-title">Clinic roster</h2><span className="caption">{validPreferences.length} of {eligible.length} recorded</span></div>
        <ul className="recovery-people">
          {eligible.map(slot => {
            const entry = bySlot.get(slot.id);
            const status = !entry ? "Awaiting availability" : !isCurrent(entry, slot) ? "Appointment changed" :
              entry.kind === "needs-move" ? "Needs a move" : "Can help";
            return <li key={slot.id}>
              <button type="button" aria-pressed={editing?.id === slot.id} onClick={() => {
                setSelected(slot.id);
                setShowRequest(false);
                setConflict(undefined);
              }}>
                <span><strong>{slot.alias}</strong><small>{slotLabel(clinic, slot)}{entry && isCurrent(entry, slot) &&
                  ` · ${entry.origin === "reply" ? "Shared reply" : entry.origin === "organizer" ? "Organizer entry" :
                    entry.origin === "handoff" ? "Desk handoff file" : "Source unavailable"}`}</small></span>
                <span className={`recovery-availability${status === "Needs a move" ? " needs-move" : ""}`}>{status}</span>
              </button>
            </li>;
          })}
        </ul>
      </section>
      {editing && <section className="panel recovery-editor" aria-labelledby="recovery-editor-title">
        <div className="panel-heading"><h2 id="recovery-editor-title">{editing.alias}</h2><span className="caption">{slotLabel(clinic, editing)}</span></div>
        <p className="muted">Record the team’s availability or send them a reply link. Availability stays in your planning browser.</p>
        <fieldset className="recovery-editor-controls" disabled={!hasFreshRead || availabilityBusy}>
          <AvailabilityForm key={`${editorRevision}:${editing.id}:${editing.revision}:${editingPreference?.kind}:${editingPreference?.acceptableSlotIds.join(",")}`}
            slot={editing} data={data} initial={editingPreference} onSave={save} />
          <div className="recovery-editor-footer">
            {showRequest ? <ShareLink key={editing.id} value={linkFor(clinic.id, realm, { request: refFor(editing) })} label="Copy availability request" /> :
              <button type="button" className="button secondary" onClick={() => setShowRequest(true)}>Get availability link</button>}
            {editingPreference && <button type="button" className="button secondary" onClick={() =>
              changeAnswer({ slotId: editing.id, reviewed: editingPreference })}>Clear availability</button>}
          </div>
        </fieldset>
        <p className="caption" role="status">{feedback}</p>
      </section>}
    </div>
    {hasRecoveryWorkspace(realm) && <HandoffPanel data={data} eligible={eligible} saved={preferences}
      hasFreshRead={hasFreshRead && !availabilityBusy} onImport={importAnswers} />}
    <section className="panel recovery-results" id="recovery-plan" tabIndex={-1} aria-labelledby="recovery-plan-title">
      <div className="panel-heading recovery-result-heading">
        <div><h2 id="recovery-plan-title">Recovery plan</h2>
          <p className="muted">{!requested ? "Record an availability request to find exchanges." : hasRecoveryWorkspace(realm) ?
            "Send each proposal invite to the team named below." : "Review the moves and let one of the teams open each exchange."}</p></div>
        {requested > 0 && plan && <p role="status" className="recovery-score"><strong>Plan covers {plan.optimal.rescued} of {requested} requests</strong>
          <span>{plan.pairOnly.rescued} with pairs alone</span></p>}
      </div>
      {plan && Boolean(conflictCount) && <p className="caption">The plan excludes {conflictCount} {conflictCount === 1 ? "move that overlaps" : "moves that overlap"} with other confirmed bookings.</p>}
      {requested > 0 && plan && !plan.optimal.cycles.length && <p className="notice">There’s no compatible exchange yet. Check the unmatched requests below.</p>}
      <div className="recovery-cycles">
        {plan?.optimal.cycles.map(cycle => {
          const refs = cycle.slots.map(refFor);
          const opener = hasRecoveryWorkspace(realm) && cycle.slots.find(slot => slot.id === proposedOpener(refs).slotId);
          const invite = linkFor(clinic.id, realm, { plan: refs });
          return <article key={cycle.slots.map(slot => slot.id).join("-")} className="recovery-cycle">
            <div className="panel-heading"><h3>{cycle.slots.length === 2 ? "Two-team swap" : cycle.slots.length === 3 ? "Three-team rotation" : "Four-team rotation"}</h3>
              <span className="caption">{cycle.rescued} {cycle.rescued === 1 ? "request" : "requests"} matched</span></div>
            <ExchangeSteps slots={cycle.slots} clinic={clinic} />
            {opener && <p className="caption"><strong>{opener.alias} opens the proposal.</strong> The other teams use its confirmed approval link.</p>}
            {hasFreshRead && (sharing === cycle.slots[0].id ?
              <ShareLink key={cycle.slots.map(slot => `${slot.id}:${slot.revision}`).join("-")}
                value={invite} label={opener ? `Copy proposal invite for ${opener.alias}` : "Copy exchange link"} /> :
              <div className="button-row">
                <a href={invite} className="button secondary">Review exchange</a>
                <button type="button" className="button secondary" onClick={() => setSharing(cycle.slots[0].id)}>
                  {opener ? "Get proposal invite" : "Share exchange"}
                </button>
              </div>)}
          </article>;
        })}
      </div>
      {plan && plan.unresolved.length > 0 && <div className="recovery-unmatched"><h3>Still needs a time</h3>
        <ul>{plan.unresolved.map(slot => <li key={slot.id}>{slot.alias} <span>{slotLabel(clinic, slot)}</span></li>)}</ul></div>}
      {hasRecoveryWorkspace(realm) && (Boolean(plan?.unresolved.length) || (checkOneAnswer && !questionFresh)) &&
        <div className="notice recovery-next-answer">
          <h3>Could one more answer help?</h3>
          <p className="caption">Check whether a team that has not replied could help unblock requests already recorded here.</p>
          {!questionFresh ? <p role="status">Refresh the calendar and load any newer answers before checking.</p> :
            !checkOneAnswer ? <button type="button" className="button secondary" onClick={() => setCheckOneAnswer(true)}>Check one more answer</button> :
            question ? <>
              <p role="status"><strong>Could {question.team.alias} take {slotLabel(clinic, question.time)}?</strong> If yes, {question.possible} of {requested} recorded requests could match, up from {question.current}.</p>
              <p className="caption">This is an estimate, not a new plan. Availability and approval are still needed. Nothing has been changed or sent.</p>
              <button type="button" className="button secondary" onClick={() => {
                setSelected(question.team.id);
                setShowRequest(true);
                document.getElementById("recovery-availability")?.focus();
              }}>Open availability request for {question.team.alias}</button>
            </> : <p role="status">No single new answer matches all recorded requests with the saved availability and current calendars.</p>}
        </div>}
    </section>
  </>;
}

function BackupRotation({ snapshot, original, realm }: { snapshot: BackupSnapshot; original: Proposal; realm: string }) {
  const [excluded, setExcluded] = useState("");
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  const active = useRef(true);
  const lock = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const { clinic } = snapshot;
  const proposalId = original.id;
  const saved = readPreferences(clinic.id, realm, availableSlots(snapshot));
  const result = recoveryBackup(snapshot, proposalId, excluded, saved, original);

  async function review(cycle: RecoveryCycle) {
    if (lock.current) return;
    lock.current = true;
    setChecking(true);
    setNotice("");
    try {
      const fresh = await readRecoveryView(clinic.id, realm, snapshot.proposals.map(p => p.id));
      const latest = recoveryBackup(fresh, proposalId, excluded, readPreferences(clinic.id, realm, availableSlots(fresh)), original);
      const prior = cycle.slots.map(refFor);
      const match = latest.cycles.find(item => item.slots.length === prior.length && item.slots.every((slot, i) => isCurrent(prior[i], slot)));
      if (!active.current) return;
      if (fresh.chainTime < snapshot.chainTime || latest.state !== "ready" || !match) {
        setNotice("The schedule or exchange changed. Refresh statuses and review the backup again.");
        return;
      }
      window.location.assign(linkFor(clinic.id, realm, { plan: match.slots.map(refFor) }));
    } catch {
      if (active.current) setNotice("Onyx could not confirm the replacement. No invitation was opened.");
    } finally {
      lock.current = false;
      if (active.current) setChecking(false);
    }
  }
  const excludedName = result.choices.find(slot => slot.holder === excluded)?.alias;
  return <section aria-label={`Backup for exchange #${proposalId}`}>
    <h4>Find another rotation</h4>
    <p className="caption">Use availability saved in this browser. This changes no bookings or approvals.</p>
    <label htmlFor={`backup-team-${proposalId}`}>Team that can’t move</label>
    <select id={`backup-team-${proposalId}`} value={excluded} disabled={checking} onChange={event => { setExcluded(event.currentTarget.value); setNotice(""); }}>
      <option value="">Choose a team</option>
      {result.choices.map(slot => <option key={slot.id} value={slot.holder}>{slot.alias || `Booking #${slot.id}`}</option>)}
    </select>
    {result.state !== "choose" && result.state !== "unavailable" && <>
      <p role="status">{result.rescued} remaining {result.rescued === 1 ? "request can" : "requests can"} be recovered.
        {excludedName && ` This backup does not move ${excludedName}.`}</p>
      {result.state === "draft" && <p className="notice">Draft only. Ask the team that opened the original to withdraw it, or wait until it can no longer settle. Keep this panel open to check the withdrawal.</p>}
      {!result.cycles.length && <p>No compatible backup with the saved availability and confirmed calendars. Check with the remaining teams or import the other desk’s answers.</p>}
      {result.cycles.map(cycle => <div key={cycle.slots.map(slot => slot.id).join("-")} className="recovery-cycle">
        <ExchangeSteps slots={cycle.slots} clinic={clinic} />
        {result.state === "ready" && <button type="button" className="button secondary" disabled={checking}
          onClick={() => void review(cycle)}>{checking ? "Checking Onyx…" : "Review as a new proposal"}</button>}
      </div>)}
      {result.remaining.length > 0 && <p className="caption">Still needs a time: {new Intl.ListFormat("en").format(result.remaining.map(slot => slot.alias || `Booking #${slot.id}`))}.</p>}
      {result.state === "ready" && result.cycles.length > 0 && <p className="caption">Every affected team must approve its exact new move. Prior approvals do not carry over.</p>}
    </>}
    {notice && <p className="notice" role="status">{notice}</p>}
  </section>;
}

function RecoveryRequest({ data, request, hasFreshRead }: { data: RecoveryData; request: BookingRef; hasFreshRead: boolean }) {
  const [response, setResponse] = useState<RecoveryPreference>();
  const slot = availableSlots(data).find(candidate => isCurrent(request, candidate));
  if (data.chainTime >= data.clinic.cutoff) return <section className="panel narrow"><h2>The exchange window has closed</h2></section>;
  if (!slot) return <section className="panel narrow"><h2>This appointment changed</h2>
    <p className="muted">Ask your organizer for an updated availability link.</p></section>;
  return <section className="panel narrow recovery-request">
    <h2>{slot.alias}</h2>
    <RecoveryTeamSummary clinic={data.clinic} current={slot} cutoff={data.clinic.cutoff} />
    <p className="muted">Tell your organizer which appointments work. Your booking changes only after every affected team approves and the exchange settles.</p>
    {response ? <>
      <ShareLink value={linkFor(data.clinic.id, data.realm, { response })} label="Copy response link" />
      <p className="caption">Share this link only with your organizer. Anyone with the link can read the selected times.</p>
      <button className="button secondary" type="button" onClick={() => setResponse(undefined)}>Change response</button>
    </> : <fieldset className="recovery-editor-controls" disabled={!hasFreshRead}>
      <AvailabilityForm slot={slot} data={data} onSave={setResponse} />
    </fieldset>}
  </section>;
}

function RecoveryExchange({ data, plan, wallet, hasFreshRead, tracked, updateTracking }: {
  data: RecoveryData; plan: BookingRef[]; wallet: Wallet; hasFreshRead: boolean; tracked: number[];
  updateTracking: (id: number, track: boolean) => boolean;
}) {
  const [notice, setNotice] = useState("");
  const [checking, setChecking] = useState(false);
  const [confirmed, setConfirmed] = useState<{ id: number; matches: boolean; state: string; expiry: number }>();
  const [failedProposal, setFailedProposal] = useState<number>();
  const [proposalCheck, setProposalCheck] = useState(0);
  const { clinic, realm } = data;
  const findSlots = (snapshot: RecoveryData) => {
    const available = availableSlots(snapshot);
    const exact = plan.map(ref => available.find(slot => isCurrent(ref, slot)));
    return exact.every(slot => slot !== undefined) ? exact : undefined;
  };
  const slots = findSlots(data);
  const overlapping = slots && overlappingMoves(data, slots);
  const canPropose = hasFreshRead && calendarChecked(data) && !overlapping?.length;
  const index = slots?.findIndex(slot => slot.holder === wallet.account?.address) ?? -1;
  const opener = hasRecoveryWorkspace(realm) ? proposedOpener(plan) : undefined;
  const openerName = opener && slots?.find(slot => slot.id === opener.slotId)?.alias;
  const isOpener = Boolean(opener && opener.holder === wallet.account?.address);
  const createdProposalId = wallet.creation?.kind === "proposal" && wallet.creation.clinic === clinic.id &&
    (wallet.creation.realm ?? REALM) === realm ? wallet.creation.id : undefined;
  const savedProposalId = opener && isOpener && wallet.account?.chainId === NETWORK
    ? lastProposal(opener.holder, clinic.id, realm) : undefined;
  const proposalId = createdProposalId ?? savedProposalId;
  const knownProposal = confirmed?.id === proposalId ? confirmed : undefined;
  const activeProposal = knownProposal && (knownProposal.state === "open" || knownProposal.state === "blocked") &&
    data.chainTime < knownProposal.expiry;
  const isMatchingProposal = knownProposal?.matches === true && Boolean(activeProposal || knownProposal.state === "settled");
  const findingProposal = proposalId !== undefined && !knownProposal;
  const existingOpenProposal = opener && activeProposal && !isMatchingProposal;
  const confirmedHref = proposalId === undefined ? undefined : proposalHref(clinic.id, proposalId, realm);

  useEffect(() => {
    if (hasRecoveryWorkspace(realm) && isMatchingProposal && proposalId !== undefined && !tracked.includes(proposalId)) {
      updateTracking(proposalId, true);
    }
  }, [isMatchingProposal, proposalId, realm, tracked, updateTracking]);

  useEffect(() => {
    if (proposalId === undefined) return;
    let active = true;
    readProposal(clinic.id, proposalId, realm).then(proposal => {
      if (!active) return;
      const first = proposal.moves.findIndex(move => isCurrent(plan[0], move.gives));
      const matches = proposal.id === proposalId && proposal.clinic === clinic.id && first >= 0 &&
        proposal.moves.length === plan.length && plan.every((ref, index) => {
          const move = proposal.moves[(first + index) % plan.length];
          const destination = plan[(index + 1) % plan.length];
          return isCurrent(ref, move.gives) && move.holder === ref.holder && move.receives.holder === ref.holder &&
            move.receives.id === destination.slotId && move.receives.revision === destination.slotRevision + 1;
        });
      setConfirmed({ id: proposalId, matches, state: proposal.state, expiry: proposal.expiry });
      setFailedProposal(undefined);
    }).catch(() => { if (active) setFailedProposal(proposalId); });
    return () => { active = false; };
  }, [clinic.id, data.chainTime, plan, proposalCheck, proposalId, realm]);

  async function openProposal() {
    if (checking || !canPropose || !wallet.ready || index < 0 || findingProposal || isMatchingProposal ||
        existingOpenProposal || (opener && !isOpener)) return;
    setChecking(true);
    setNotice("");
    try {
      const snapshot = await readSchedule(clinic.id, realm);
      const exact = findSlots(snapshot);
      if (!exact || exact[index].holder !== wallet.account?.address) {
        setNotice("A booking changed. Ask your organizer for a fresh recovery plan.");
        return;
      }
      if (!calendarChecked(snapshot)) {
        setNotice("Onyx could not check calendar conflicts. Try again when the check is available.");
        return;
      }
      if (overlappingMoves(snapshot, exact).length) {
        setNotice("Another booking now overlaps with a move. Ask your organizer for a fresh recovery plan.");
        return;
      }
      const [first, second, third, fourth] = [...exact.slice(index), ...exact.slice(0, index)];
      const expiry = proposalDeadline(snapshot, exact);
      if (expiry <= snapshot.chainTime) { setNotice("The approval window has closed."); return; }
      if (hasRecoveryWorkspace(realm)) {
        await wallet.send("ProposeCycle", [clinic.id, first.id, second.id, third?.id ?? 0, fourth?.id ?? 0,
          first.revision, second.revision, third?.revision ?? 0, fourth?.revision ?? 0, expiry], "Exchange proposal", clinic.id, realm);
      } else {
        await wallet.send("Propose", [clinic.id, first.id, second.id, third?.id ?? 0,
          first.revision, second.revision, third?.revision ?? 0, expiry], "Exchange proposal", clinic.id, realm);
      }
    } catch { setNotice("Onyx could not refresh these appointments. Try again when the roster is available."); }
    finally { setChecking(false); }
  }

  let nextAction: ReactNode;
  if (!isMatchingProposal && slots) {
    if (existingOpenProposal && confirmedHref) {
      nextAction = <>
        <p className="muted">You have another open proposal in this clinic. Complete or withdraw it to open this exchange.</p>
        <a className="button secondary" href={confirmedHref}>Review your open proposal</a>
      </>;
    } else if (findingProposal && failedProposal === proposalId && opener) {
      nextAction = <>
        <p className="muted" role="status">Onyx could not check your saved proposal.</p>
        <button className="button secondary" type="button" onClick={() => {
          setFailedProposal(undefined);
          setProposalCheck(count => count + 1);
        }}>Retry proposal check</button>
      </>;
    } else if (findingProposal) {
      nextAction = <p className="muted" role="status">Checking the last confirmed proposal.</p>;
    } else if (wallet.account?.chainId === NETWORK && opener && !isOpener) {
      nextAction = <p className="muted" role="status">{index >= 0 ?
        `Ask your organizer for the confirmed approval link after ${openerName} opens the proposal.` :
        `Only the wallet enrolled as ${openerName} can open this proposal invite in SlotSwitch.`}</p>;
    } else if (canPropose && wallet.account?.chainId !== NETWORK) {
      nextAction = <button className="button secondary" type="button" onClick={wallet.connect} disabled={wallet.busy}>
        {openerName ? `Connect the ${openerName} wallet` : "Connect Adena to propose"}</button>;
    } else if (canPropose && index >= 0) {
      nextAction = <button type="button" className="button primary" disabled={!wallet.ready || checking} onClick={openProposal}>
        {checking ? "Checking appointments…" : opener ? "Propose and approve my move" : "Create proposal"}</button>;
    } else if (canPropose) {
      nextAction = <p className="muted">One of the teams listed above can create the proposal.</p>;
    }
  }

  return <section className="panel narrow recovery-request">
    <h2>{isMatchingProposal ? "The exact proposal is on Onyx" : slots ? "Review the exact exchange" :
      data.chainTime >= clinic.cutoff ? "The exchange window has closed" : "One of these bookings changed"}</h2>
    {slots ? <>
      {index >= 0 && wallet.account?.chainId === NETWORK && <RecoveryTeamSummary clinic={clinic}
        current={slots[index]} proposed={slots[(index + 1) % slots.length]} cutoff={proposalDeadline(data, slots)} />}
      <ExchangeSteps slots={slots} clinic={clinic} />
      <p className="muted">{isMatchingProposal ?
        "Each team approves its exact move on the confirmed proposal." : openerName ?
          `${openerName} opens this proposal and approves their move. The other teams approve from the confirmed approval link.` :
          "Each team must approve this exact plan before the appointments move."}</p>
      {(index < 0 || wallet.account?.chainId !== NETWORK) && <p className="caption">Approval cutoff {deadlineTime(proposalDeadline(data, slots))}</p>}
      {Boolean(overlapping?.length) && <div className="notice" role="status">
        <strong>Another booking overlaps with this exchange</strong>
        <ul className="recovery-conflicting-teams">{overlapping?.map(slot => <li key={slot.id}>{slot.alias}</li>)}</ul>
      </div>}
      {nextAction && <div className="button-row">{nextAction}</div>}
    </> : !isMatchingProposal && <p className="muted">Ask your organizer to rerun the plan with the current roster.</p>}
    {isMatchingProposal && proposalId !== undefined && confirmedHref && <>
      <a className="button primary" href={confirmedHref} onClick={wallet.clearCreation}>Open confirmed proposal</a>
      {opener && slots && knownProposal.state === "open" && <>
        <p className="muted">Send this confirmed approval link to the other teams.</p>
        <ShareLink label="Copy confirmed approval link" value={new URL(confirmedHref, location.origin).href} />
      </>}
      {hasRecoveryWorkspace(realm) && <details className="recovery-status-manual" open>
        <summary>Send the exchange back to your organizer</summary>
        <ShareLink label="Copy organizer handoff"
          value={recoveryHandoffHref(clinic.id, realm, proposalId, location.origin)} />
        {tracked.includes(proposalId) && <a href={recoveryStatusHref(clinic.id, realm, [proposalId], location.origin)}>Follow approvals and both rosters</a>}
      </details>}
    </>}
    {notice && <p className="notice" role="status">{notice}</p>}
  </section>;
}

export function Recovery({ id, refresh, wallet, realm = REALM, readOnly = false }: {
  id: number; refresh: number; wallet: Wallet; realm?: string; readOnly?: boolean;
}) {
  const [data, setData] = useState<RecoveryData>();
  const [error, setError] = useState("");
  const [checkAgain, setCheckAgain] = useState(0);
  const [link, setLink] = useState(() => readLink(id, realm));
  const trackingKey = recoveryTrackingKey(id, realm);
  const [tracked, setTracked] = useState(() => readTrackedExchanges(trackingKey));
  const updateTracking = useCallback((proposal: number, track: boolean) => {
    const current = readTrackedExchanges(trackingKey, tracked);
    if (current.includes(proposal) === track) {
      if (current.join() !== tracked.join()) setTracked(current);
      return true;
    }
    if (track && current.length >= maxStatusProposals) return false;
    const next = track ? [...current, proposal] : current.filter(existing => existing !== proposal);
    setTracked(next);
    return saveTrackedExchanges(trackingKey, next);
  }, [tracked, trackingKey]);
  const sharedIds = link && "status" in link ? link.status : undefined;
  const incomingId = link && "track" in link ? link.track : undefined;
  const showStatus = Boolean(sharedIds);
  const invalidLink = link === null;
  useEffect(() => {
    const updateLink = () => setLink(readLink(id, realm));
    const updateTracked = (event: StorageEvent) => {
      if (event.key === trackingKey || event.key === null) setTracked(readTrackedExchanges(trackingKey));
    };
    window.addEventListener("hashchange", updateLink);
    window.addEventListener("storage", updateTracked);
    return () => {
      window.removeEventListener("hashchange", updateLink);
      window.removeEventListener("storage", updateTracked);
    };
  }, [id, realm, trackingKey]);
  useEffect(() => {
    if (invalidLink || (readOnly && !showStatus)) return;
    let active = true;
    let poll: number;
    async function read() {
      let retry = !showStatus;
      try {
        const snapshot = showStatus ? { clinic: await readClinic(id, realm), roster: [], chainTime: 0, realm } :
          await readSchedule(id, realm);
        if (active) { setData(snapshot); setError(""); }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Onyx could not load the clinic.");
        retry = true;
      }
      if (active && retry) poll = window.setTimeout(read, 15000);
    }
    void read();
    return () => { active = false; window.clearTimeout(poll); };
  }, [id, refresh, realm, readOnly, checkAgain, showStatus, invalidLink]);

  const title = showStatus ? "Recovery status" : link && "request" in link ? "Share your availability" :
    link && "plan" in link ? "Suggested exchange" : hasRecoveryWorkspace(realm) ? "Recovery workspace" : "Recover the schedule";
  const clearanceUnavailable = !showStatus && hasRecoveryWorkspace(realm) && data && !error && !calendarChecked(data) && data.chainTime < data.clinic.cutoff;
  const workspaceStatus = data && !readOnly && !invalidLink && hasRecoveryWorkspace(realm) &&
    (!link || "response" in link || "track" in link) && <RecoveryStatus
      clinic={data.clinic} realm={realm} refresh={refresh}
      trackedIds={tracked} incomingId={incomingId} updateTracking={updateTracking}
      renderBackup={(snapshot, original) => <BackupRotation key={original.id} snapshot={snapshot} original={original} realm={realm} />} />;
  return <div className="recovery">
    <header className="page-head recovery-head">
      <div><a className="recovery-breadcrumb" href={clinicHref(id, realm)}>← {clinicLabel(id, realm)}</a><h1>{title}</h1>
        {!link && <p className="muted">{hasRecoveryWorkspace(realm) ?
          "Find swaps and rotations for two to four teams with upcoming appointments, even after the clinic starts." :
          "Find a set of exchanges that gives the most teams an appointment they can attend."}</p>}</div>
      <a href={showStatus ? plannerHref(id, realm) : clinicHref(id, realm)} className="button secondary">
        {showStatus ? "Recovery planner" : "Confirmed roster"}</a>
    </header>
    {error && <div className="notice recovery-calendar-status">
      <p role="status">{error}{data && " Showing the last confirmed roster. Actions pause until Onyx responds."}</p>
      <button type="button" className="button secondary" onClick={() => setCheckAgain(previous => previous + 1)}>Retry Onyx read</button>
    </div>}
    {clearanceUnavailable && <div className="notice recovery-calendar-status">
      <span role="status">Calendar checks are unavailable. {link && "plan" in link ? "Proposing is paused while Onyx reconnects." :
        "You can record availability while Onyx reconnects."}</span>
      <button type="button" className="button secondary" onClick={() => setCheckAgain(previous => previous + 1)}>Retry calendar checks</button>
    </div>}
    {incomingId !== undefined && workspaceStatus}
    {sharedIds ? data ? <RecoveryStatus key={location.hash} clinic={data.clinic} realm={realm}
      refresh={refresh} sharedIds={sharedIds} /> : !error && <p className="panel muted" role="status">Opening recovery status on Onyx.</p> :
      readOnly ? <section className="panel narrow"><h2>Recovery for this clinic has ended</h2>
      <p className="muted">The clinic roster and its exchange receipts are still available.</p>
      <a className="button secondary" href="/example">Try the recovery example</a></section> :
      invalidLink ? <section className="panel narrow"><h2>That recovery link is incomplete</h2>
      <a href={plannerHref(id, realm)}>Open the clinic recovery planner</a></section> :
      !data ? !error && <p className="panel muted" role="status">Reading the clinic roster on Onyx.</p> :
        link && "plan" in link ? <RecoveryExchange key={location.hash} data={data} plan={link.plan} wallet={wallet}
          hasFreshRead={!error} tracked={tracked} updateTracking={updateTracking} /> :
          link && "request" in link ? <RecoveryRequest key={location.hash} data={data} request={link.request} hasFreshRead={!error} /> :
            <RecoveryPlanner key={link && "response" in link ? location.hash : "planner"} data={data} hasFreshRead={!error}
              response={link && "response" in link ? link.response : undefined} tracked={tracked.length} />}
    {incomingId === undefined && workspaceStatus}
  </div>;
}
