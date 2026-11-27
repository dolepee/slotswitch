import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { NETWORK, REALM, deadlineTime, localTime, readClinic, readProposal, readRoster, readTip } from "./chain.ts";
import type { Clinic, Reservation } from "./chain.ts";
import { clinicHref, clinicLabel, proposalHref } from "./routes.ts";
import { findRecoveryPlan } from "./recovery.ts";
import type { RecoveryPreference } from "./recovery.ts";
import { addressPattern } from "./wallet.ts";
import type { Wallet } from "./wallet.ts";
import "./recovery.css";

type BookingRef = { slotId: number; slotRevision: number; holder: string };
type RecoveryLink = { request: BookingRef } | { response: RecoveryPreference } | { plan: BookingRef[] };
type RecoveryData = { clinic: Clinic; roster: Reservation[]; chainTime: number; realm: string };
type SavedAvailability = RecoveryPreference & { origin?: "organizer" | "reply" };

const plannerHref = (clinic: number, realm: string) => clinicHref(clinic, realm) + "/recovery";
const storageKey = (clinic: number, realm: string) => `slotswitch-availability:${realm}:${clinic}`;
const isId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const refFor = (slot: Reservation): BookingRef => ({ slotId: slot.id, slotRevision: slot.revision, holder: slot.holder });
const isCurrent = (ref: BookingRef, slot: Reservation) => ref.slotId === slot.id && ref.slotRevision === slot.revision && ref.holder === slot.holder;

function isBookingRef(value: unknown): value is BookingRef {
  if (typeof value !== "object" || !value) return false;
  const ref = value as Partial<BookingRef>;
  return isId(ref.slotId) && isId(ref.slotRevision) && typeof ref.holder === "string" && addressPattern.test(ref.holder);
}

function isPreference(value: unknown): value is RecoveryPreference {
  if (!isBookingRef(value)) return false;
  const entry = value as Partial<RecoveryPreference>;
  return (entry.kind === "needs-move" || entry.kind === "can-help") && Array.isArray(entry.acceptableSlotIds) &&
    entry.acceptableSlotIds.length <= 11 && entry.acceptableSlotIds.every(id => isId(id) && id !== value.slotId) &&
    new Set(entry.acceptableSlotIds).size === entry.acceptableSlotIds.length;
}

function readLink(clinic: number, realm: string): RecoveryLink | null | undefined {
  if (!location.hash) return;
  try {
    const fields = new URLSearchParams(location.hash.slice(1));
    if (fields.size !== 1) return null;
    const [key, raw] = [...fields][0];
    if (raw.length > 1024) return null;
    const { clinicId, payload, realm: linkRealm = REALM } = JSON.parse(raw);
    if (clinicId !== clinic || linkRealm !== realm) return null;
    if (key === "request" && isBookingRef(payload)) return { request: payload };
    if (key === "response" && isPreference(payload)) return { response: payload };
    if (key === "plan" && Array.isArray(payload) && [2, 3].includes(payload.length) && payload.every(isBookingRef) &&
        new Set(payload.map(ref => ref.slotId)).size === payload.length && new Set(payload.map(ref => ref.holder)).size === payload.length) {
      return { plan: payload };
    }
  } catch { /* An incomplete or invalid link has no planning authority. */ }
  return null;
}

function readPreferences(clinic: number, realm: string): SavedAvailability[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(clinic, realm)) ?? "[]");
    return Array.isArray(saved) ? saved.slice(0, 12).filter(isPreference) : [];
  } catch { return []; }
}

function linkFor(clinicId: number, realm: string, link: RecoveryLink) {
  const [type, payload] = Object.entries(link)[0];
  const url = new URL(plannerHref(clinicId, realm), location.origin);
  url.hash = new URLSearchParams({ [type]: JSON.stringify({ clinicId, realm, payload }) }).toString();
  return url.href;
}

const slotLabel = (clinic: Clinic, slot: Reservation) => `${slot.issuer === clinic.issuers[0] ? "Desk A" : "Desk B"} · ${localTime(slot.start)} WAT`;

function availableSlots({ clinic, roster, chainTime }: RecoveryData) {
  if (!clinic.accepted || chainTime >= clinic.cutoff) return [];
  return roster.filter(slot => slot.active && slot.holder && slot.start > chainTime + 1)
    .sort((a, b) => a.start - b.start || a.id - b.id);
}

function proposalDeadline(data: RecoveryData, slots: Reservation[]) {
  return Math.min(data.clinic.cutoff, data.chainTime + 86400, ...slots.map(slot => slot.start - 1));
}

async function readSchedule(id: number, realm: string): Promise<RecoveryData> {
  const [clinic, roster, tip] = await Promise.all([readClinic(id, realm), readRoster(id, realm), readTip()]);
  if (clinic.id !== id) throw new Error("Onyx could not find this clinic.");
  return { clinic, roster, realm, chainTime: tip.time };
}

function ShareLink({ value, label }: { value: string; label: string }) {
  const [feedback, setFeedback] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("Link copied.");
    } catch { setFeedback("Select the link below to copy it."); }
  }
  return <div className="recovery-share">
    <button className="button secondary" type="button" onClick={copy}>{label}</button>
    {feedback && <p className="caption" role="status">{feedback}</p>}
    <label>Shareable link<input aria-label={label + " address"} readOnly value={value} onFocus={event => event.currentTarget.select()} /></label>
  </div>;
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
          <span><strong>{slotLabel(clinic, choice)}</strong><small>Currently {choice.alias}</small></span>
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

function RecoveryPlanner({ data, hasFreshRead, response }: { data: RecoveryData; hasFreshRead: boolean; response?: RecoveryPreference }) {
  const { clinic, realm, chainTime } = data;
  const eligible = availableSlots(data);
  const [preferences, setPreferences] = useState<SavedAvailability[]>(() => readPreferences(clinic.id, realm));
  const [selected, setSelected] = useState(eligible[0]?.id);
  const [feedback, setFeedback] = useState("");
  const [showRequest, setShowRequest] = useState(false);
  const [sharing, setSharing] = useState<number>();
  const [responseReviewed, setResponseReviewed] = useState(false);
  const responseSlot = response && eligible.find(slot => isCurrent(response, slot));
  const currentAnswer = responseSlot && preferences.find(entry => isCurrent(entry, responseSlot));
  const editing = eligible.find(slot => slot.id === selected) ?? eligible[0];
  const bySlot = new Map(preferences.map(entry => [entry.slotId, entry]));
  const editingPreference = editing && preferences.find(entry => isCurrent(entry, editing));
  const validPreferences = preferences.filter(entry => eligible.some(slot => isCurrent(entry, slot)));
  const plan = findRecoveryPlan(eligible, validPreferences, { chainTime });
  const requested = validPreferences.filter(entry => entry.kind === "needs-move").length;

  function persist(next: SavedAvailability[], text: string) {
    setPreferences(next);
    try {
      localStorage.setItem(storageKey(clinic.id, realm), JSON.stringify(next));
      setFeedback(text);
    } catch { setFeedback(text + " This browser is keeping changes for the current tab only."); }
  }

  function save(entry: RecoveryPreference, origin: NonNullable<SavedAvailability["origin"]> = "organizer") {
    const slot = eligible.find(candidate => isCurrent(entry, candidate));
    if (!hasFreshRead || !slot) return;
    persist([...preferences.filter(existing => existing.slotId !== entry.slotId), { ...entry, origin }], `Availability saved for ${slot.alias}.`);
  }

  const timesFor = (entry: RecoveryPreference) => eligible.filter(slot => entry.acceptableSlotIds.includes(slot.id))
    .map(slot => slotLabel(clinic, slot)).join(", ") || "No eligible alternatives";

  if (!eligible.length) return <section className="panel">
    <h2>{chainTime >= clinic.cutoff ? "The exchange window has closed" : "No appointments to plan yet"}</h2>
    <p className="muted">Recovery needs future appointments from an accepted clinic.</p>
    <a className="button secondary" href="/example">Try the recovery example</a>
  </section>;

  return <>
    {response && !responseReviewed && <section className="panel recovery-import" aria-labelledby="response-heading">
      <h2 id="response-heading">Review shared availability</h2>
      {responseSlot ? <>
        <p>Unsigned reply for {responseSlot.alias}. Confirm the source and times before using it.</p>
        <dl className="recovery-reply-review">
          {currentAnswer && <div><dt>Saved availability</dt><dd>{currentAnswer.kind === "needs-move" ? "Needs a move" : "Can help"} · {timesFor(currentAnswer)}</dd></div>}
          <div><dt>Shared reply</dt><dd>{response.kind === "needs-move" ? "Needs a move" : "Can help"} · {timesFor(response)}</dd></div>
        </dl>
        <button type="button" className="button primary" disabled={!hasFreshRead} onClick={() => {
          save(response, "reply");
          setSelected(response.slotId);
          setResponseReviewed(true);
          history.replaceState(null, "", plannerHref(clinic.id, realm));
        }}>{currentAnswer ? "Replace saved availability" : "Use this reply"}</button>
      </> : <p className="muted">That team’s appointment changed after the link was made. Ask for availability against the current appointment.</p>}
    </section>}
    <div className="recovery-workspace">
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
              }}>
                <span><strong>{slot.alias}</strong><small>{slotLabel(clinic, slot)}{entry && isCurrent(entry, slot) &&
                  ` · ${entry.origin === "reply" ? "Shared reply" : entry.origin === "organizer" ? "Organizer entry" : "Source unavailable"}`}</small></span>
                <span className={`recovery-availability${status === "Needs a move" ? " needs-move" : ""}`}>{status}</span>
              </button>
            </li>;
          })}
        </ul>
      </section>
      {editing && <section className="panel recovery-editor" aria-labelledby="recovery-editor-title">
        <div className="panel-heading"><h2 id="recovery-editor-title">{editing.alias}</h2><span className="caption">{slotLabel(clinic, editing)}</span></div>
        <p className="muted">Record the team’s availability or send them a reply link. Availability stays in your planning browser.</p>
        <fieldset className="recovery-editor-controls" disabled={!hasFreshRead}>
          <AvailabilityForm key={`${editing.id}:${editing.revision}:${editingPreference?.kind}:${editingPreference?.acceptableSlotIds.join(",")}`}
            slot={editing} data={data} initial={editingPreference} onSave={save} />
          <div className="recovery-editor-footer">
            {showRequest ? <ShareLink key={editing.id} value={linkFor(clinic.id, realm, { request: refFor(editing) })} label="Copy availability request" /> :
              <button type="button" className="button secondary" onClick={() => setShowRequest(true)}>Get availability link</button>}
            {editingPreference && <button type="button" className="button secondary" onClick={() =>
              persist(preferences.filter(entry => entry.slotId !== editing.id), `Availability cleared for ${editing.alias}.`)}>Clear availability</button>}
          </div>
        </fieldset>
        <p className="caption" role="status">{feedback}</p>
      </section>}
    </div>
    <section className="panel recovery-results" aria-labelledby="recovery-plan-title">
      <div className="panel-heading recovery-result-heading">
        <div><h2 id="recovery-plan-title">Recovery plan</h2>
          <p className="muted">{requested ? "Review the moves and let one of the teams open each exchange." : "Record an availability request to find exchanges."}</p></div>
        {requested > 0 && <p role="status" className="recovery-score"><strong>Plan covers {plan.optimal.rescued} of {requested} requests</strong>
          <span>{plan.pairOnly.rescued} with pairs alone</span></p>}
      </div>
      {requested > 0 && !plan.optimal.cycles.length && <p className="notice">There’s no compatible exchange yet. Check the unmatched requests below.</p>}
      <div className="recovery-cycles">
        {plan.optimal.cycles.map(cycle => <article key={cycle.slots.map(slot => slot.id).join("-")} className="recovery-cycle">
          <div className="panel-heading"><h3>{cycle.slots.length === 2 ? "Two-team swap" : "Three-team rotation"}</h3>
            <span className="caption">{cycle.rescued} {cycle.rescued === 1 ? "request" : "requests"} matched</span></div>
          <ExchangeSteps slots={cycle.slots} clinic={clinic} />
          {hasFreshRead && (sharing === cycle.slots[0].id ?
            <ShareLink key={cycle.slots.map(slot => `${slot.id}:${slot.revision}`).join("-")}
              value={linkFor(clinic.id, realm, { plan: cycle.slots.map(refFor) })} label="Copy exchange link" /> :
            <div className="button-row">
              <a href={linkFor(clinic.id, realm, { plan: cycle.slots.map(refFor) })} className="button secondary">Review exchange</a>
              <button type="button" className="button secondary" onClick={() => setSharing(cycle.slots[0].id)}>Share exchange</button>
            </div>)}
        </article>)}
      </div>
      {plan.unresolved.length > 0 && <div className="recovery-unmatched"><h3>Still needs a time</h3>
        <ul>{plan.unresolved.map(slot => <li key={slot.id}>{slot.alias} <span>{slotLabel(clinic, slot)}</span></li>)}</ul></div>}
    </section>
  </>;
}

function RecoveryRequest({ data, request, hasFreshRead }: { data: RecoveryData; request: BookingRef; hasFreshRead: boolean }) {
  const [response, setResponse] = useState<RecoveryPreference>();
  const slot = availableSlots(data).find(candidate => isCurrent(request, candidate));
  if (!slot) return <section className="panel narrow"><h2>This appointment changed</h2>
    <p className="muted">Ask your organizer for an updated availability link.</p></section>;
  return <section className="panel narrow recovery-request">
    <div className="panel-heading"><h2>{slot.alias}</h2><span className="caption">{slotLabel(data.clinic, slot)}</span></div>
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

function RecoveryExchange({ data, plan, wallet, hasFreshRead }: {
  data: RecoveryData; plan: BookingRef[]; wallet: Wallet; hasFreshRead: boolean;
}) {
  const [notice, setNotice] = useState("");
  const [checking, setChecking] = useState(false);
  const [confirmed, setConfirmed] = useState<{ id: number; matches: boolean }>();
  const { clinic, realm } = data;
  const findSlots = (snapshot: RecoveryData) => {
    const available = availableSlots(snapshot);
    const exact = plan.map(ref => available.find(slot => isCurrent(ref, slot)));
    return exact.every(slot => slot !== undefined) ? exact : undefined;
  };
  const slots = findSlots(data);
  const index = slots?.findIndex(slot => slot.holder === wallet.account?.address) ?? -1;
  const proposalId = wallet.creation?.kind === "proposal" && wallet.creation.clinic === clinic.id &&
    (wallet.creation.realm ?? REALM) === realm ? wallet.creation.id : undefined;
  const isMatchingProposal = confirmed?.id === proposalId && confirmed?.matches;
  const findingProposal = proposalId !== undefined && confirmed?.id !== proposalId;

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
      setConfirmed({ id: proposalId, matches });
    }).catch(() => { /* Retry on the next confirmed roster read. */ });
    return () => { active = false; };
  }, [clinic.id, data.chainTime, plan, proposalId, realm]);

  async function openProposal() {
    if (checking || !hasFreshRead || !wallet.ready || index < 0) return;
    setChecking(true);
    setNotice("");
    try {
      const snapshot = await readSchedule(clinic.id, realm);
      const exact = findSlots(snapshot);
      if (!exact || exact[index].holder !== wallet.account?.address) {
        setNotice("A booking changed. Ask your organizer for a fresh recovery plan.");
        return;
      }
      const [first, second, third] = [...exact.slice(index), ...exact.slice(0, index)];
      const expiry = proposalDeadline(snapshot, exact);
      if (expiry <= snapshot.chainTime) { setNotice("The approval window has closed."); return; }
      await wallet.send("Propose", [clinic.id, first.id, second.id, third?.id ?? 0,
        first.revision, second.revision, third?.revision ?? 0, expiry], "Exchange proposal", clinic.id, realm);
    } catch { setNotice("Onyx could not refresh these appointments. Try again when the roster is available."); }
    finally { setChecking(false); }
  }

  return <section className="panel narrow recovery-request">
    <h2>{isMatchingProposal ? "The exact proposal is on Onyx" : slots ? "Review the exact exchange" : "One of these bookings changed"}</h2>
    {slots ? <>
      <ExchangeSteps slots={slots} clinic={clinic} />
      <p className="muted">Each team must approve this exact plan before the appointments move.</p>
      <p className="caption">Approval cutoff {deadlineTime(proposalDeadline(data, slots))}</p>
      <div className="button-row">
        {isMatchingProposal ? null : findingProposal ? <p className="muted" role="status">Checking the last confirmed proposal.</p> :
          wallet.account?.chainId !== NETWORK ? <button className="button secondary" type="button" onClick={wallet.connect} disabled={wallet.busy}>Connect Adena to propose</button> :
            index >= 0 ? <button type="button" className="button primary" disabled={!hasFreshRead || !wallet.ready || checking} onClick={openProposal}>
              {checking ? "Checking appointments…" : "Create proposal"}</button> :
              <p className="muted">One of the teams listed above can create the proposal.</p>}
      </div>
    </> : !isMatchingProposal && <p className="muted">Ask your organizer to rerun the plan with the current roster.</p>}
    {isMatchingProposal && proposalId !== undefined && <a className="button primary" href={proposalHref(clinic.id, proposalId, realm)}
      onClick={wallet.clearCreation}>Open confirmed proposal</a>}
    {notice && <p className="notice" role="status">{notice}</p>}
  </section>;
}

export function Recovery({ id, refresh, wallet, realm = REALM, readOnly = false }: {
  id: number; refresh: number; wallet: Wallet; realm?: string; readOnly?: boolean;
}) {
  const [data, setData] = useState<RecoveryData>();
  const [error, setError] = useState("");
  const [link, setLink] = useState(() => readLink(id, realm));
  useEffect(() => {
    const updateLink = () => setLink(readLink(id, realm));
    window.addEventListener("hashchange", updateLink);
    return () => window.removeEventListener("hashchange", updateLink);
  }, [id, realm]);
  useEffect(() => {
    let active = true;
    let sequence = 0;
    async function read() {
      const request = ++sequence;
      try {
        const snapshot = await readSchedule(id, realm);
        if (active && sequence === request) { setData(snapshot); setError(""); }
      } catch (reason) {
        if (active && sequence === request) setError(reason instanceof Error ? reason.message : "Onyx could not load the clinic.");
      }
    }
    void read();
    const poll = window.setInterval(read, 15000);
    return () => { active = false; window.clearInterval(poll); };
  }, [id, refresh, realm]);

  const title = link && "request" in link ? "Share your availability" : link && "plan" in link ? "Suggested exchange" : "Recover the schedule";
  return <div className="recovery">
    <header className="page-head recovery-head">
      <div><a className="recovery-breadcrumb" href={clinicHref(id, realm)}>← {clinicLabel(id, realm)}</a><h1>{title}</h1>
        {!link && <p className="muted">Find a set of exchanges that gives the most teams an appointment they can attend.</p>}</div>
      <a href={clinicHref(id, realm)} className="button secondary">Confirmed roster</a>
    </header>
    {error && <p className="notice" role="status">{error}{data && " Showing the last confirmed roster. Actions pause until Onyx responds."}</p>}
    {readOnly ? <section className="panel narrow"><h2>Recovery for this clinic has ended</h2>
      <p className="muted">The clinic roster and its exchange receipts are still available.</p>
      <a className="button secondary" href="/example">Try the recovery example</a></section> :
      link === null ? <section className="panel narrow"><h2>That recovery link is incomplete</h2>
      <a href={plannerHref(id, realm)}>Open the clinic recovery planner</a></section> :
      !data ? !error && <p className="panel muted" role="status">Reading the clinic roster on Onyx.</p> :
        link && "plan" in link ? <RecoveryExchange key={location.hash} data={data} plan={link.plan} wallet={wallet} hasFreshRead={!error} /> :
          link && "request" in link ? <RecoveryRequest key={location.hash} data={data} request={link.request} hasFreshRead={!error} /> :
            <RecoveryPlanner key={link && "response" in link ? location.hash : "planner"} data={data} hasFreshRead={!error}
              response={link && "response" in link ? link.response : undefined} />}
  </div>;
}
