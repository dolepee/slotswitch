import { useEffect, useState } from "react";
import { NETWORK, REALM, blockLink, localTime, resultLink, txLink } from "./chain.ts";
import type { Reservation, TxRef } from "./chain.ts";
import { findRecoveryPlan } from "./recovery.ts";
import type { RecoveryCycle, RecoveryPreference } from "./recovery.ts";
import { coordinatorMatches } from "./recoveryComparison.ts";
import "./recovery-example.css";

type Snapshot = TxRef & { time: number };
type Settlement = TxRef & { proposal: number; slots: number[] };
type Refusal = TxRef & { proposal: number; reason: string };
type CrossClinicSettlement = TxRef & { id: number; kind: "swap" | "vacancy" };
type RecoveryFixture = {
  chain: string;
  realm: string;
  synthetic: boolean;
  clinic: number;
  snapshot: Snapshot;
  roster: Reservation[];
  preferences: RecoveryPreference[];
  focusSlot: number;
  settlements: Settlement[];
  refusals: Refusal[];
  crossClinicSettlements?: CrossClinicSettlement[];
  crossClinicRefusal?: TxRef;
  duringClinic?: TxRef & { clinic: number; proposal: number; calendarRefusal: TxRef };
};

const readFixture = async (signal: AbortSignal): Promise<RecoveryFixture> => {
  const response = await fetch("/recovery-example.json", { signal });
  if (!response.ok) throw new Error("Recovery example unavailable");
  const fixture: RecoveryFixture = await response.json();
  if (fixture.chain !== NETWORK || fixture.realm !== REALM || !fixture.synthetic || fixture.roster?.length !== 12 ||
    fixture.preferences?.length !== 9 || fixture.settlements?.length !== 3 || fixture.refusals?.length !== 2 ||
    !Number.isSafeInteger(fixture.snapshot?.time) || !fixture.roster.some(slot => slot.id === fixture.focusSlot)) {
    throw new Error("Recovery example unavailable");
  }
  return fixture;
};

const formatBlock = (height: number) => `Block ${height.toLocaleString("en-US")}`;
const exchangeName = (count: number) => count === 2 ? "Two-team swap" : "Three-team rotation";

function Score({ label, count, requested }: { label: string; count: number; requested: number }) {
  return <div className="example-score-row">
    <div><span>{label}</span><strong>{count} of {requested}</strong></div>
    <div className="example-score-track" aria-hidden="true">
      <span style={{ transform: `scaleX(${requested ? count / requested : 0})` }} />
    </div>
  </div>;
}

function SuggestedCycle({ cycle, label }: { cycle: RecoveryCycle; label: (slot: Reservation) => string }) {
  return <li className="example-cycle">
    <h3>{exchangeName(cycle.slots.length)}</h3>
    <ul>
      {cycle.slots.map((slot, index) => {
        const to = cycle.slots[(index + 1) % cycle.slots.length];
        return <li key={slot.id}><strong>{slot.alias}</strong><span>{label(slot)} <span>→</span> {label(to)}</span></li>;
      })}
    </ul>
  </li>;
}

function RecoveryWorkspace({ fixture }: { fixture: RecoveryFixture }) {
  const { roster, snapshot } = fixture;
  const [preferences, setPreferences] = useState(fixture.preferences);
  const [selectedId, setSelectedId] = useState(fixture.focusSlot);
  const selected = roster.find(slot => slot.id === selectedId) ?? roster[0];
  const activePreference = preferences.find(entry => entry.slotId === selected.id);
  const kind = activePreference?.kind ?? "no-response";
  const selectedTimes = activePreference?.acceptableSlotIds ?? [];
  const slotLabel = (slot: Reservation) => `${localTime(slot.start)} · ${slot.issuer === roster[0].issuer ? "Desk A" : "Desk B"}`;
  const requested = preferences.filter(entry => entry.kind === "needs-move").length;
  const current = findRecoveryPlan(roster, preferences, { chainTime: snapshot.time });
  const coordinated = coordinatorMatches(roster, preferences);
  const recorded = findRecoveryPlan(roster, fixture.preferences, { chainTime: snapshot.time });
  const onyxCount = fixture.settlements.reduce((count, item) => count + item.slots.length, 0);

  function changeKind(next: RecoveryPreference["kind"] | "no-response", acceptableSlotIds: readonly number[] = selectedTimes) {
    const remaining = preferences.filter(entry => entry.slotId !== selected.id);
    if (next === "no-response") { setPreferences(remaining); return; }
    setPreferences([...remaining, { slotId: selected.id, slotRevision: selected.revision,
      holder: selected.holder, kind: next, acceptableSlotIds }]);
  }

  function changeTime(slotId: number, checked: boolean) {
    if (kind === "no-response") return;
    changeKind(kind, checked ? [...selectedTimes, slotId] : selectedTimes.filter(id => id !== slotId));
  }

  return <div className="example-recovery">
    <header className="example-intro">
      <div>
        <h1>Recover a schedule across two desks</h1>
        <p className="example-lead">Every appointment was booked. Nine teams needed another time. Each desk controls its appointments, and each team approves its exact move.</p>
        <p className="caption">12 bookings from a synthetic Onyx test · Times in WAT · No wallet needed</p>
      </div>
      <section className="example-score" aria-label="Requests matched" aria-live="polite" aria-atomic="true">
        <h2>Requests matched</h2>
        <Score label="SlotSwitch swaps and rotations" count={current.optimal.rescued} requested={requested} />
        <Score label="Coordinator with write access" count={coordinated} requested={requested} />
        <Score label="Two-team swaps only" count={current.pairOnly.rescued} requested={requested} />
      </section>
    </header>
    <section className="panel compact example-authority" aria-label="How permissions differ">
      <p>A coordinator who can edit both calendars can apply their assignment directly. SlotSwitch gives each desk control over issuing appointments. Every affected team authorizes its own move, and both desks read the same confirmed roster.</p>
      {import.meta.env.VITE_SLOTSWITCH_V4 === "true" && fixture.duringClinic &&
        <div className="button-row">
          <a className="button secondary" href={`/v4/clinic/${fixture.duringClinic.clinic}/proposal/${fixture.duringClinic.proposal}`}>Four-team rotation after opening ↗</a>
          <a href={resultLink(fixture.duringClinic.calendarRefusal.height)}>Calendar conflict refused ↗</a>
        </div>}
    </section>
    <div className="example-workspace">
      <section className="panel example-editor" aria-labelledby="example-edit-heading">
        <div className="panel-heading"><h2 id="example-edit-heading">Edit availability</h2>
          <button className="example-reset" type="button" onClick={() => { setPreferences(fixture.preferences); setSelectedId(fixture.focusSlot); }}
            disabled={preferences === fixture.preferences && selectedId === fixture.focusSlot}>Reset sample</button></div>
        <p className="muted">Try removing Team D’s time from Team F’s availability.</p>
        <div className="example-controls">
          <label>Team<select value={selected.id} onChange={event => setSelectedId(Number(event.currentTarget.value))}>
            {roster.map(slot => <option key={slot.id} value={slot.id}>{slot.alias}</option>)}
          </select></label>
          <label>Availability<select value={kind} onChange={event => changeKind(event.currentTarget.value as typeof kind)}>
            <option value="needs-move">Needs a move</option><option value="can-help">Can help</option><option value="no-response">No response</option>
          </select></label>
        </div>
        <p className="caption example-current-time">{selected.alias}’s current appointment is {slotLabel(selected)}.</p>
        <fieldset className="example-times" disabled={kind === "no-response"}>
          <legend>Appointments {selected.alias} can take</legend>
          {kind === "no-response" && <p className="caption">Choose an availability status to enter their times.</p>}
          <div className="example-times-grid">
            {roster.filter(slot => slot.id !== selected.id).map(slot => <label key={slot.id}>
              <input type="checkbox" checked={selectedTimes.includes(slot.id)} onChange={event => changeTime(slot.id, event.currentTarget.checked)} />
              <span><strong>{slot.alias}</strong><small>{slotLabel(slot)}</small></span>
            </label>)}
          </div>
        </fieldset>
      </section>
      <section className="panel example-suggestions" aria-labelledby="example-suggestions-heading">
        <h2 id="example-suggestions-heading">Suggested exchanges</h2>
        <p className="muted">This recorded example uses two- and three-team exchanges. Each exchange applies all its moves together after approval.</p>
        {current.optimal.cycles.length ? <ul className="example-cycle-list">
          {current.optimal.cycles.map(cycle => <SuggestedCycle key={cycle.slots.map(slot => slot.id).join("-")} cycle={cycle} label={slotLabel} />)}
        </ul> : <p className="notice example-empty">The current availability does not produce an exchange.</p>}
        {current.unresolved.length > 0 && <div className="example-unresolved">
          <h3>Still needs a time</h3>
          <ul>{current.unresolved.map(slot => <li key={slot.id}>
            <strong>{slot.alias}</strong>
            <span>{preferences.find(entry => entry.slotId === slot.id)?.acceptableSlotIds.length ?
              "No compatible exchange in this plan" : "No alternative time entered"}</span>
          </li>)}</ul>
        </div>}
      </section>
    </div>
    <section className="panel example-onyx" aria-labelledby="example-onyx-heading">
      <div className="example-onyx-heading"><div>
        <h2 id="example-onyx-heading">What settled on Onyx</h2>
        <p className="muted">Three separate transactions recovered {onyxCount} of the original {fixture.preferences.length} requests.
          {recorded.unresolved.length === 1 && ` ${recorded.unresolved[0].alias} was still unmatched.`}</p>
        <a className="caption example-snapshot" href={blockLink(snapshot.height)}>Starting roster checkpoint · {formatBlock(snapshot.height)}</a>
      </div><a className="button secondary" href={`/clinic/${fixture.clinic}`}>View confirmed roster</a></div>
      <ul className="example-proof-list">
        {fixture.settlements.map(item => <li key={item.proposal}>
          <a href={`/clinic/${fixture.clinic}/proposal/${item.proposal}`}>
            <strong>{exchangeName(item.slots.length)} receipt</strong>
            <span>{item.slots.map(id => roster.find(slot => slot.id === id)?.alias).join(", ")}</span>
            <small>{formatBlock(item.height)}</small>
          </a>
        </li>)}
      </ul>
      <div className="example-proofs-footer">
        <div><h3>Rejected exchanges</h3><ul>
          {fixture.refusals.map(item => <li key={item.height}><a href={resultLink(item.height)}>
            {item.reason === "proposal is stale" ? "Stale exchange" : "Exchange with withdrawn consent"}</a> <small>{formatBlock(item.height)}</small></li>)}
        </ul></div>
        <div><h3>Across clinics</h3>
          {(import.meta.env.VITE_SLOTSWITCH_V3 === "true" || import.meta.env.VITE_SLOTSWITCH_V4 === "true") && fixture.crossClinicSettlements?.length ?
            <ul>{fixture.crossClinicSettlements.map(item => <li key={item.id}>
              <a href={`/v3/transfers/${item.id}`}>{item.kind === "vacancy" ? "Move to an open appointment" : "Swap bookings across clinics"}</a>{" "}
              <small><a href={txLink(item.hash)}>{formatBlock(item.height)} ↗</a></small>
            </li>)}
              {fixture.crossClinicRefusal && <li>
                <a href={resultLink(fixture.crossClinicRefusal.height)}>Stale transfer rejected ↗</a>{" "}
                <small><a href={txLink(fixture.crossClinicRefusal.hash)}>View transaction</a></small>
              </li>}
            </ul> :
            <ul><li><a href="/transfers/1">Read the cross-clinic transfer receipt</a></li></ul>}
        </div>
      </div>
    </section>
  </div>;
}

export function RecoveryExample() {
  const [fixture, setFixture] = useState<RecoveryFixture>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    readFixture(controller.signal).then(setFixture).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, []);
  if (fixture) return <RecoveryWorkspace fixture={fixture} />;
  return <section className="panel narrow" aria-live="polite">
    <h1>Recover a schedule across two desks</h1>
    <p className="muted">{failed ? "The sample could not load. Open the confirmed clinic to see the finished schedule." : "Loading the recorded clinic."}</p>
    {failed && <a href="/clinic/3">View confirmed roster</a>}
  </section>;
}
