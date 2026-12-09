import { useEffect, useState } from "react";
import { CONSENT_REALM, NETWORK, REALM, RECOVERY_REALM, blockLink, localTime, resultLink, txLink } from "./chain.ts";
import type { Reservation, TxRef } from "./chain.ts";
import { findRecoveryPlan } from "./recovery.ts";
import type { RecoveryCycle, RecoveryPreference } from "./recovery.ts";
import { coordinatorMatches } from "./recoveryComparison.ts";
import { v3Enabled, v4Enabled, v5Enabled } from "./deployment.ts";
import { recordedRecoveryApprovals, recoveryProofPath } from "./recoveryApprovalHistory.ts";
import { clinicHref, proposalHref } from "./routes.ts";
import "./recovery-example.css";

type Snapshot = TxRef & { time: number };
type Settlement = TxRef & { proposal: number; slots: number[] };
type Refusal = TxRef & { proposal: number; reason: string };
type CrossClinicSettlement = TxRef & { id: number; kind: "swap" | "vacancy" };
type ReplayInputs = {
  snapshot: Snapshot;
  roster: Reservation[];
  preferences: RecoveryPreference[];
  focusSlot: number;
};
type RecoveryFixture = ReplayInputs & {
  chain: string;
  realm: string;
  synthetic: boolean;
  clinic: number;
  settlements: Settlement[];
  refusals: Refusal[];
  crossClinicSettlements?: CrossClinicSettlement[];
  crossClinicRefusal?: TxRef;
  duringClinic?: TxRef & { clinic: number; proposal: number; calendarRefusal: TxRef };
};
type HostedFixture = {
  chain: string;
  synthetic: boolean;
  replay: ReplayInputs;
  duringClinic: TxRef & {
    realm: string; clinic: number; proposal: number; before: Reservation[]; after: Reservation[];
  };
};
type ExampleFixture = { hosted: HostedFixture } | { archive: RecoveryFixture };
const v4Replay = { scenario: "clinic-10", realm: RECOVERY_REALM, clinic: 10 };
const v5Replay = { scenario: "clinic-v5-4", realm: CONSENT_REALM, clinic: 4 };
const featuredReplay = v5Enabled ? v5Replay : v4Replay;
export const recoveryExampleHref = v4Enabled ? `/example?scenario=${featuredReplay.scenario}` : "/example";
export const featuredRecoveryReceipt = proposalHref(featuredReplay.clinic, 1, featuredReplay.realm);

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

async function readHostedFixture(example: typeof v4Replay, signal: AbortSignal): Promise<HostedFixture> {
  const proof = recoveryProofPath(example.realm, example.clinic, 1);
  if (!proof) throw new Error("Clinic replay unavailable");
  const response = await fetch(proof, { signal });
  if (!response.ok) throw new Error("Clinic replay unavailable");
  const fixture: HostedFixture = await response.json();
  const { replay, duringClinic } = fixture;
  if (fixture.chain !== NETWORK || !fixture.synthetic || duringClinic?.realm !== example.realm ||
    duringClinic.clinic !== example.clinic || duringClinic.proposal !== 1 || duringClinic.before?.length !== 4 || duringClinic.after?.length !== 4 ||
    replay?.roster?.length !== 12 || replay.preferences?.length !== 4 ||
    !Number.isSafeInteger(replay.snapshot?.time) || !Number.isSafeInteger(replay.snapshot?.height) ||
    !replay.roster.some(slot => slot.id === replay.focusSlot) ||
    (example.realm === CONSENT_REALM && !recordedRecoveryApprovals(fixture, example.realm, example.clinic, 1))) {
    throw new Error("Clinic replay unavailable");
  }
  return fixture;
}

const formatBlock = (height: number) => `Block ${height.toLocaleString("en-US")}`;
const exchangeName = (count: number) => count === 2 ? "Two-team swap" : count === 3 ? "Three-team rotation" : "Four-team rotation";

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

function RecoveryWorkspace({ fixture }: { fixture: ExampleFixture }) {
  const hosted = "hosted" in fixture ? fixture.hosted : undefined;
  const archive = "archive" in fixture ? fixture.archive : undefined;
  const inputs = "hosted" in fixture ? fixture.hosted.replay : fixture.archive;
  const { snapshot } = inputs;
  const roster = hosted ? [...inputs.roster].sort((left, right) => left.alias.localeCompare(right.alias, "en", { numeric: true })) : inputs.roster;
  const [preferences, setPreferences] = useState(inputs.preferences);
  const [selectedId, setSelectedId] = useState(inputs.focusSlot);
  const selected = roster.find(slot => slot.id === selectedId) ?? roster[0];
  const activePreference = preferences.find(entry => entry.slotId === selected.id);
  const kind = activePreference?.kind ?? "no-response";
  const selectedTimes = activePreference?.acceptableSlotIds ?? [];
  const focusTime = inputs.preferences.find(entry => entry.slotId === inputs.focusSlot)?.acceptableSlotIds[0];
  const focusAlternate = roster.find(slot => slot.id === focusTime);
  const latest = hosted?.duringClinic.realm === CONSENT_REALM;
  const slotLabel = (slot: Reservation) => `${localTime(slot.start)} · ${slot.issuer === inputs.roster[0].issuer ? "Desk A" : "Desk B"}`;
  const requested = preferences.filter(entry => entry.kind === "needs-move").length;
  const current = findRecoveryPlan(roster, preferences, { chainTime: snapshot.time, maxCycleSize: hosted ? 4 : 3 });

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
        <h1>{hosted ? "Recover four bookings after opening" : "Recover a schedule across two desks"}</h1>
        <p className="example-lead">{hosted ? "The mentor clinic was already open. Four teams needed new times, and no pair swap met their requests. Use their recorded availability to find a rotation across both desks." :
          "Every appointment was booked. Nine teams needed another time. Each desk controls its appointments, and each team approves its exact move."}</p>
        <p className="caption">{hosted ? `${latest ? "V5 " : ""}Clinic #${hosted.duringClinic.clinic} · 12 synthetic Onyx bookings · Times in WAT (UTC+1) · No wallet needed` : "12 bookings from a synthetic Onyx test · Times in WAT · No wallet needed"}</p>
        {latest && <a className="text-action example-snapshot" href="#example-onyx-heading">See the four approvals and both rosters</a>}
      </div>
      <section className="example-score" aria-label="Requests matched" aria-live="polite" aria-atomic="true">
        <h2>Requests matched</h2>
        <Score label="SlotSwitch swaps and rotations" count={current.optimal.rescued} requested={requested} />
        {archive && <Score label="Coordinator with write access" count={coordinatorMatches(roster, preferences)} requested={requested} />}
        <Score label="Two-team swaps only" count={current.pairOnly.rescued} requested={requested} />
      </section>
    </header>
    {archive && <section className="panel compact example-authority" aria-label="How permissions differ">
      <p>A coordinator who can edit both calendars can apply their assignment directly. SlotSwitch gives each desk control over issuing appointments. Every affected team authorizes its own move, and both desks read the same confirmed roster.</p>
      {v4Enabled && archive.duringClinic &&
        <div className="button-row">
          <a className="button secondary" href={recoveryExampleHref}>Try the Clinic #{featuredReplay.clinic} recovery ↗</a>
          <a href={`/v4/clinic/${archive.duringClinic.clinic}/proposal/${archive.duringClinic.proposal}`}>Earlier four-team receipt ↗</a>
          <a href={resultLink(archive.duringClinic.calendarRefusal.height)}>Calendar conflict refused ↗</a>
        </div>}
    </section>}
    <div className="example-workspace">
      <section className="panel example-editor" aria-labelledby="example-edit-heading">
        <div className="panel-heading"><h2 id="example-edit-heading">Edit availability</h2>
          <button className="example-reset" type="button" onClick={() => { setPreferences(inputs.preferences); setSelectedId(inputs.focusSlot); }}
            disabled={preferences === inputs.preferences && selectedId === inputs.focusSlot}>Reset sample</button></div>
        <p className="muted">{hosted ? (selected.id === inputs.focusSlot && focusAlternate ?
          `Uncheck ${focusAlternate.alias}’s time to see what happens when ${selected.alias} can’t take it.` :
          "Change which times this team can take.") :
          "Try removing Team D’s time from Team F’s availability."}</p>
        {hosted && <p className="caption">Changing availability reruns the planner in your browser. The Onyx receipt below still shows the original settlement.</p>}
        <div className="example-controls">
          <label>Team<select value={selected.id} onChange={event => setSelectedId(Number(event.currentTarget.value))}>
            {roster.map(slot => <option key={slot.id} value={slot.id} disabled={hosted && slot.start <= snapshot.time}>{slot.alias}{hosted && slot.start <= snapshot.time ? " (started)" : ""}</option>)}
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
              <input type="checkbox" checked={selectedTimes.includes(slot.id)} disabled={hosted && slot.start <= snapshot.time}
                onChange={event => changeTime(slot.id, event.currentTarget.checked)} />
              <span><strong>{slot.alias}</strong><small>{slotLabel(slot)}{hosted && slot.start <= snapshot.time ? " · Started" : ""}</small></span>
            </label>)}
          </div>
        </fieldset>
      </section>
      <section className="panel example-suggestions" aria-labelledby="example-suggestions-heading">
        <h2 id="example-suggestions-heading">Suggested exchanges</h2>
        <p className="muted">{hosted ? "Each team would take the next team’s time. In the live app, every affected team approves its exact move before the bookings change together." :
          "This recorded example uses two- and three-team exchanges. Each exchange applies all its moves together after approval."}</p>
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
    {hosted && <HostedProof fixture={hosted} />}
    {archive && <ArchiveProofs fixture={archive} />}
  </div>;
}

function HostedProof({ fixture }: { fixture: HostedFixture }) {
  const { replay: { snapshot }, duringClinic: { clinic, proposal, realm } } = fixture;
  const liveV5 = realm === CONSENT_REALM;
  const approvals = liveV5 ? recordedRecoveryApprovals(fixture, realm, clinic, proposal) : undefined;
  const roster = clinicHref(clinic, realm);

  return <section className="panel example-onyx" aria-labelledby="example-onyx-heading">
    <div className="example-onyx-heading"><div>
      <h2 id="example-onyx-heading">What settled on Onyx</h2>
      <p className="muted">In the recorded test, four teams approved their exact moves{liveV5 ? " with Adena" : ""}. The last approval settled all four bookings in one transaction. The other eight bookings stayed unchanged.</p>
      {!liveV5 && <a className="caption example-snapshot" href={txLink(snapshot.hash)}>Proposal transaction · {formatBlock(snapshot.height)}</a>}
    </div><a className="button secondary" href={proposalHref(clinic, proposal, realm)}>Open confirmed Onyx receipt</a></div>
    {approvals && <ul className="example-proof-list example-approval-list" aria-label="Four Adena approvals">
      {approvals.map(event => <li key={event.hash}>
        <a href={txLink(event.hash)}><strong>{event.actor}</strong><span>{event.action}</span><small>{formatBlock(event.height)} ↗</small></a>
      </li>)}
    </ul>}
    {liveV5 && <div className="button-row example-desk-links">
      {clinic === 4 && proposal === 1 && <a href="/clinic-4-proof/">Read the approval proof without JavaScript</a>}
      <a href={`${roster}?desk=a`}>Desk A roster</a>
      <a href={`${roster}?desk=b`}>Desk B roster</a>
    </div>}
    <HostedRosterComparison fixture={fixture} />
    <a className="caption example-snapshot" href={liveV5 ? `/example?scenario=${v4Replay.scenario}` : "/example"}>
      {liveV5 ? "Open the earlier V4 replay" : "Try the nine-request example"}
    </a>
  </section>;
}

function HostedRosterComparison({ fixture }: { fixture: HostedFixture }) {
  const { replay, duringClinic } = fixture;
  const confirmedById = new Map(duringClinic.after.map(slot => [slot.id, slot]));
  const desks = [...new Set(replay.roster.map(slot => slot.issuer))];
  const rosterByTime = [...replay.roster].sort((left, right) => left.start - right.start);

  return <details className="example-roster-proof">
    <summary>Compare all 12 bookings</summary>
    <p className="muted">This comparison applies the receipt’s four moves to the recorded proposal roster. Eight bookings stayed unchanged.</p>
    <div className="example-roster-desks">
      {desks.map((issuer, index) => <table key={issuer}>
        <caption>{index === 0 ? "Desk A" : "Desk B"}</caption>
        <thead><tr><th scope="col">Time (WAT)</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
        <tbody>
          {rosterByTime.filter(slot => slot.issuer === issuer).map(slot => {
            const confirmed = confirmedById.get(slot.id);
            return <tr key={slot.id} className={confirmed ? "example-roster-changed" : undefined}>
              <th scope="row">{localTime(slot.start)}</th>
              <td>{slot.alias}</td>
              <td>{confirmed ? <strong>{confirmed.alias}</strong> : <>{slot.alias} <small>Unchanged</small></>}</td>
            </tr>;
          })}
        </tbody>
      </table>)}
    </div>
    <a className="caption example-snapshot" href={txLink(duringClinic.hash)}>Settlement transaction · {formatBlock(duringClinic.height)}</a>
  </details>;
}

function ArchiveProofs({ fixture }: { fixture: RecoveryFixture }) {
  const { roster, snapshot } = fixture;
  const recorded = findRecoveryPlan(roster, fixture.preferences, { chainTime: snapshot.time });
  const onyxCount = fixture.settlements.reduce((count, item) => count + item.slots.length, 0);
  return <section className="panel example-onyx" aria-labelledby="example-onyx-heading">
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
          {v3Enabled && fixture.crossClinicSettlements?.length ?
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
    </section>;
}

export function RecoveryExample() {
  const scenario = new URLSearchParams(location.search).get("scenario");
  const hosted = v5Enabled && scenario === v5Replay.scenario ? v5Replay :
    v4Enabled && scenario === v4Replay.scenario ? v4Replay : undefined;
  const [fixture, setFixture] = useState<ExampleFixture>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const request = hosted ? readHostedFixture(hosted, controller.signal).then(data => ({ hosted: data })) :
      readFixture(controller.signal).then(data => ({ archive: data }));
    request.then(setFixture).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [hosted]);
  if (fixture) return <>
    <p className="caption">Want to try what happens when a team can no longer move? <a href="/practice">Practise replacing a rotation</a>.</p>
    <RecoveryWorkspace fixture={fixture} />
  </>;
  return <section className="panel narrow" aria-live="polite">
    <h1>{hosted ? "Recover four bookings after opening" : "Recover a schedule across two desks"}</h1>
    <p className="muted">{failed ? "The sample could not load. Open the confirmed clinic to see the finished schedule." : "Loading the recorded clinic."}</p>
    {failed && <a href={hosted ? proposalHref(hosted.clinic, 1, hosted.realm) : "/clinic/3"}>{hosted ? "Open confirmed Onyx receipt" : "View confirmed roster"}</a>}
  </section>;
}
