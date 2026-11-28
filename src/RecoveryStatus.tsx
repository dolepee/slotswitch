import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { deadlineTime, localTime, readProposal } from "./chain.ts";
import type { Clinic, Proposal, Reservation } from "./chain.ts";
import { clinicHref, proposalHref } from "./routes.ts";
import { maxStatusProposals, proposalIdFromLink, recoveryStatusHref, statusProposalIds } from "./Recovery.status.ts";
import { ShareLink } from "./Recovery.ShareLink.tsx";

type ProposalSnapshot = { proposal?: Proposal; unavailable?: boolean };

const statuses: Record<string, string> = {
  blocked: "Calendar conflict", stale: "Booking changed", expired: "Expired", closed: "Closed or unavailable", settled: "Settled",
};

function ExchangeStatus({ snapshot }: { snapshot?: ProposalSnapshot }) {
  if (!snapshot) return <p className="caption">Checking Onyx…</p>;
  const { proposal, unavailable } = snapshot;
  if (!proposal) return <p className="caption">Onyx could not load this exchange.</p>;
  const pending = proposal.moves.filter(move => !move.approved).map(move => move.gives.alias || "A team");
  const status = proposal.state === "open" ? (pending.length ? "Waiting for approvals" : "Ready to settle") :
    statuses[proposal.state] ?? "Status unavailable";
  const teams = new Intl.ListFormat("en").format(pending);
  return <>
    <p><span className={`tag${proposal.state === "settled" ? " confirmed" : ""}`}>{status}</span>
      {unavailable && <span className="caption"> Last confirmed status</span>}</p>
    {(proposal.state === "open" || proposal.state === "blocked") && pending.length > 0 &&
      <p>Waiting for {teams}.</p>}
    {proposal.expiry > 0 && proposal.state !== "settled" &&
      <p className="caption">Approval cutoff {deadlineTime(proposal.expiry)}</p>}
    {proposal.state === "closed" && <p className="caption">The exchange is no longer readable on Onyx.</p>}
  </>;
}

function ConfirmedDeskRosters({ clinic, realm, roster, hasFreshRead }: {
  clinic: Clinic; realm: string; roster: Reservation[]; hasFreshRead: boolean;
}) {
  return <div className="recovery-status-rosters">
    <div><h3>Desk rosters</h3><p className="caption">{hasFreshRead ? "Confirmed on Onyx." : "Last confirmed roster. Onyx could not refresh it."}</p></div>
    <div className="recovery-status-desks">
      {clinic.issuers.slice(0, 2).map((address, index) => {
        const desk = index === 0 ? "A" : "B";
        const bookings = roster.filter(slot => slot.active && slot.issuer === address).sort((a, b) => a.start - b.start || a.id - b.id);
        return <section key={desk} aria-label={`Desk ${desk} confirmed appointments`}>
          <div className="panel-heading"><h4>Desk {desk}</h4>
            <a href={`${clinicHref(clinic.id, realm)}?desk=${desk.toLowerCase()}`}>Open Desk {desk} roster</a></div>
          {bookings.length ? <ul className="recovery-status-bookings">{bookings.map(slot =>
            <li key={slot.id}><span>{slot.holder ? slot.alias || "Booked team" : "Open slot"}</span>
              <time dateTime={new Date(slot.start * 1000).toISOString()}>{localTime(slot.start)} WAT</time></li>)}</ul> :
            <p className="caption">No confirmed appointments.</p>}
        </section>;
      })}
    </div>
  </div>;
}

export function RecoveryStatus({ clinic, realm, roster, hasFreshRead, refresh, sharedIds }: {
  clinic: Clinic; realm: string; roster: Reservation[]; hasFreshRead: boolean; refresh: number; sharedIds?: number[];
}) {
  const storageKey = `slotswitch-recovery-status:${realm}:${clinic.id}`;
  const [ids, setIds] = useState(() => {
    if (sharedIds) return sharedIds;
    try { return statusProposalIds(JSON.parse(localStorage.getItem(storageKey) ?? "null")) ?? []; }
    catch { return []; }
  });
  const [snapshots, setSnapshots] = useState<Record<number, ProposalSnapshot>>({});
  const [input, setInput] = useState("");
  const [adding, setAdding] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [reload, setReload] = useState(0);
  const addingLock = useRef(false);

  useEffect(() => {
    if (!ids.length) return;
    let active = true;
    let timer: number;
    async function read() {
      const results = await Promise.allSettled(ids.map(async id => {
        const proposal = await readProposal(clinic.id, id, realm);
        if (proposal.clinic !== clinic.id || proposal.id !== id) throw new Error("Unexpected Onyx proposal.");
        return proposal;
      }));
      if (!active) return;
      setSnapshots(previous => Object.fromEntries(results.map((result, index) => {
        const id = ids[index];
        const value = result.status === "fulfilled" ? { proposal: result.value } :
          { proposal: previous[id]?.proposal, unavailable: true };
        return [id, value];
      })));
      timer = window.setTimeout(read, 15000);
    }
    void read();
    return () => { active = false; window.clearTimeout(timer); };
  }, [clinic.id, realm, ids, refresh, reload]);

  function update(next: number[], message: string) {
    setIds(next);
    if (!sharedIds) {
      try { localStorage.setItem(storageKey, JSON.stringify(next)); }
      catch { setFeedback(`${message} Copy the link before closing this tab.`); return; }
    }
    setFeedback(message);
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (addingLock.current || ids.length >= maxStatusProposals) return;
    const id = proposalIdFromLink(input, clinic.id, realm, location.origin);
    if (!id) { setFeedback("Paste a proposal link for this clinic."); return; }
    if (ids.includes(id)) { setFeedback("This exchange is already on the list."); return; }
    setFeedback("");
    setAdding(true);
    addingLock.current = true;
    try {
      const proposal = await readProposal(clinic.id, id, realm);
      if (proposal.clinic !== clinic.id || proposal.id !== id || !proposal.moves.length || proposal.state === "closed") {
        setFeedback("Onyx could not confirm this proposal. Ask the team for a current proposal link.");
        return;
      }
      setSnapshots(previous => ({ ...previous, [id]: { proposal } }));
      update([...ids, id], `Exchange #${id} added.`);
      setInput("");
    } catch { setFeedback("Onyx could not check the proposal. Try again."); }
    finally { addingLock.current = false; setAdding(false); }
  }

  return <section className="panel recovery-status" aria-labelledby="recovery-status-heading">
    <div className="panel-heading"><div><h2 id="recovery-status-heading">{sharedIds ? "Track these exchanges" : "Share recovery status"}</h2>
      <p className="muted">{sharedIds ? "Follow live approvals and bookings for the exchanges in this link." :
        "Add confirmed proposal links so both desks can follow approvals and bookings."}</p></div>
      {ids.length > 0 && <button type="button" className="button secondary" onClick={() => setReload(value => value + 1)}>Refresh statuses</button>}
    </div>
    {ids.length > 0 && <ul className="recovery-status-exchanges">
      {ids.map(id => <li key={id}>
        <div><h3>Exchange #{id}</h3><ExchangeStatus snapshot={snapshots[id]} /></div>
        <div className="recovery-status-actions"><a href={proposalHref(clinic.id, id, realm)}>
          {snapshots[id]?.proposal?.state === "settled" ? "Open receipt" : "Open proposal"}</a>
          <button type="button" className="button secondary" aria-label={`Remove exchange #${id} from this list`}
            disabled={adding} onClick={() => update(ids.filter(value => value !== id), `Exchange #${id} removed from this list.`)}>Remove</button></div>
      </li>)}
    </ul>}
    {ids.length < maxStatusProposals ? <form className="form recovery-status-add" onSubmit={add}>
      <label htmlFor="recovery-status-link">Confirmed proposal link</label>
      <div><input id="recovery-status-link" type="text" inputMode="url" autoComplete="off" maxLength={512}
        value={input} onChange={event => setInput(event.target.value)} required disabled={adding} />
        <button className="button secondary" type="submit" disabled={adding}>{adding ? "Checking proposal…" : "Add exchange"}</button></div>
    </form> : <p className="caption">This link holds 12 proposals. Remove one to add another.</p>}
    {feedback && <p className="caption" role="status">{feedback}</p>}
    {ids.length > 0 && <div className="recovery-status-share">
      <ShareLink key={ids.join(",")} value={recoveryStatusHref(clinic.id, realm, ids, location.origin)} label="Copy recovery status link" />
      <p className="caption">The link shares these proposals and their live status. Copy an updated link after adding or removing proposals.</p>
    </div>}
    {sharedIds && <ConfirmedDeskRosters clinic={clinic} realm={realm} roster={roster} hasFreshRead={hasFreshRead} />}
  </section>;
}
