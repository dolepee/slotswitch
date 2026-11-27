import { useEffect, useState } from "react";
import { GNOWEB, NETWORK, PACKAGE_STATUS, REALM, RPC, blockLink, deadlineTime, localTime, resultLink } from "./chain.ts";
import type { Reservation, TxRef } from "./chain.ts";
import { clinicHref, proposalHref } from "./ClinicApp.tsx";

type Approval = TxRef & { alias: string };
type Refusal = TxRef & { proposal: number; reason: string };
type Exchange = {
  clinic: number;
  proposal: number;
  before: Reservation[];
  after: Reservation[];
  approvals: Approval[];
  settlement: TxRef;
};
type Evidence = {
  chain: string;
  realm: string;
  activation: TxRef;
  recordedAt: number;
  deskAcceptances: TxRef[];
  pair: Exchange & { refusal?: Refusal };
  rotation: Exchange & { refusal: Refusal };
};

function validRef(tx?: TxRef) {
  return Boolean(tx && Number.isSafeInteger(tx.height) && tx.height > 0 &&
    typeof tx.hash === "string" && /^[\da-f]{64}$/i.test(tx.hash));
}

function ChainLink({ tx, label, refused }: { tx: TxRef; label: string; refused?: boolean }) {
  return <a className="proof-link" href={refused ? resultLink(tx.height) : RPC + "/tx?hash=0x" + tx.hash} target="_blank" rel="noreferrer">
    <strong>{label} ↗</strong><small>Block {tx.height.toLocaleString()} · {tx.hash.slice(0, 10)}…</small>
  </a>;
}

const steps = ["Original roster", "Team A approves", "Team B approves", "Team C approves", "Rotate all three", "Stale swap refused"];
const headings = [
  "Three teams need to move", "One approval is in", "Two approvals are in", "Every team has approved",
  "All three bookings changed together", "The new roster stayed intact",
];
const explanations = [
  "Team A can only make Team B’s time. Team B needs Team C’s time, and Team C needs Team A’s. A two-team swap can’t fit all three schedules.",
  "Team A accepts the move to Team B’s appointment. All four bookings still have their original holders.",
  "Team B accepts the move to Team C’s appointment. The roster stays the same while Team C decides.",
  "Team C accepts the move to Team A’s appointment. The signed exchange can now settle.",
  "One confirmed transaction moves all three assignments. Both desks now read the same updated roster. Team D keeps its appointment.",
  "A separate swap had its own approvals, but it named older booking revisions. Onyx refused it, and every assignment stayed the same.",
];

export function Replay() {
  const [evidence, setEvidence] = useState<Evidence>();
  const [error, setError] = useState(false);
  const [step, setStep] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/evidence.json", { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("Evidence unavailable");
      const result: Evidence = await response.json();
      const { rotation, pair } = result;
      if (result.chain !== NETWORK || result.realm !== REALM || rotation?.approvals?.length !== 3 ||
        rotation.before?.length !== 4 || rotation.after?.length !== 4 ||
        !rotation.approvals.every(validRef) || !validRef(rotation.settlement) || !validRef(rotation.refusal) ||
        !validRef(result.activation) || !validRef(result.deskAcceptances?.[1]) || !validRef(pair?.settlement) ||
        (pair.refusal && !validRef(pair.refusal))) throw new Error("Evidence unavailable");
      setEvidence(result);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, []);

  if (!evidence) return <section className="panel narrow" aria-live="polite">
    <h1>See a three-way swap</h1>
    <p className="muted">{error ? "The recorded exchange is not available yet. You can check the realm on Onyx." : "Loading confirmed Onyx transactions."}</p>
    {error && <a className="button secondary" href={PACKAGE_STATUS}>Check package status ↗</a>}
  </section>;

  const { rotation, pair, activation, recordedAt, deskAcceptances } = evidence;
  const moved = step >= 4;
  const roster = moved ? rotation.after : rotation.before;
  const approvals = Math.min(step, 3);
  return <>
    <div className="page-head">
      <div><p className="kicker">RECORDED ON ONYX</p><h1>See a three-way swap</h1>
        <p className="muted">Synthetic clinic · {deadlineTime(recordedAt)} · No wallet required</p></div>
      <a className="button secondary" href={clinicHref(rotation.clinic)}>Open live roster ↗</a>
    </div>
    <div className="replay-grid">
      <section className="panel replay-story" aria-label="Exchange replay">
        <div className="timeline" aria-label="Replay steps">
          {steps.map((name, index) => <button key={name} type="button" className={index === step ? "current" : ""}
            aria-label={`${index + 1}. ${name}`} aria-current={index === step ? "step" : undefined} onClick={() => setStep(index)}>{index + 1}</button>)}
        </div>
        <div className="replay-description" aria-live="polite">
          <h2>{headings[step]}</h2><p>{explanations[step]}</p>
        </div>
        <div className="approve-list" aria-label={approvals + " of 3 approvals"}>
          {rotation.approvals.map((approval, index) => {
            const from = rotation.before.find(slot => slot.alias === approval.alias);
            const to = rotation.after.find(slot => slot.holder === from?.holder);
            return <span key={approval.alias} className={index < approvals ? "checked" : ""}>
              {index < approvals ? "✓ " : ""}{approval.alias}
              {from && to && <small>{localTime(from.start)} → {localTime(to.start)}</small>}
              <small>{index < approvals ? "Approved" : "Waiting"}</small>
            </span>;
          })}
        </div>
        <div className="replay-proof">
          {step >= 1 && step <= 3 && <ChainLink tx={rotation.approvals[step - 1]} label={rotation.approvals[step - 1].alias + " approval"} />}
          {step === 4 && <ChainLink tx={rotation.settlement} label="Confirmed settlement" />}
          {step === 5 && <ChainLink tx={rotation.refusal} label="Stale settlement refusal" refused />}
        </div>
        <div className="button-row">
          {step < steps.length - 1 ? <button className="button primary" type="button" onClick={() => setStep(step + 1)}>
            {step === 0 ? "Start replay" : "Next"} <span aria-hidden="true">→</span>
          </button> : <a className="button primary" href={proposalHref(rotation.clinic, rotation.proposal)}>Open live receipt ↗</a>}
          {step > 0 && <button className="button secondary" type="button" onClick={() => setStep(step - 1)}>Back</button>}
        </div>
      </section>
      <section className="panel roster replay-roster" aria-label="Roster at the selected event">
        <div className="panel-heading"><div><p className="kicker">{moved ? "AFTER SETTLEMENT" : "BEFORE SETTLEMENT"}</p><h2>Shared roster</h2></div>
          <span className="tag confirmed">4 bookings</span></div>
        <div className="roster-list">{roster.map((item, index) => {
          const changed = rotation.before[index].holder !== item.holder;
          return <div className={"roster-row" + (changed ? " changed" : "")} key={item.id}>
            <div className="roster-time">{localTime(item.start)}<small>WAT</small></div>
            <div><strong>{item.alias}</strong><span>{item.issuer === roster[0].issuer ? "Desk A" : "Desk B"}</span></div>
            <span className="tag">{changed ? "Moved" : moved ? "Stayed" : "Confirmed"}</span>
          </div>;
        })}</div>
      </section>
    </div>
    <section className="panel evidence-panel" aria-labelledby="evidence-heading">
      <div><p className="kicker">VERIFY THE RESULT</p><h2 id="evidence-heading">Onyx evidence</h2></div>
      <div className="evidence-links">
        <a href={GNOWEB + ":" + rotation.clinic + "/receipt/" + rotation.proposal}>Read the rotation receipt in Gno ↗</a>
        <ChainLink tx={deskAcceptances[1]} label="Desk B accepts the rotation clinic" />
        <ChainLink tx={pair.settlement} label="Two-team settlement" />
        <a href={proposalHref(pair.clinic, pair.proposal)}>Open the two-team receipt ↗</a>
        {pair.refusal && <ChainLink tx={pair.refusal} label="Two-team refusal before consent" refused />}
        <ChainLink tx={activation} label="Realm activation" />
        <a href={blockLink(activation.height)}>Inspect activation block ↗</a>
      </div>
    </section>
  </>;
}
