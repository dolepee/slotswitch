// Organiser practice: rehearse a recovery without a wallet, a signature or a network read.
// Practice runs separately from the live wallet and clinic shell.

import { useMemo, useState } from "react";
import type { Reservation } from "./chain.ts";
import { approveReplacement, planBackup, settlePractice, startPractice, withdrawOriginal } from "./practiceRehearsal.ts";

const money = (n: number) => n.toLocaleString("en-US");

export function Practice() {
  const [state, setState] = useState(startPractice);
  const [approvals, setApprovals] = useState<{ holder: string; signature: string }[]>([]);
  const [receipt, setReceipt] = useState<{ moved: number; unchanged: number; roster: Reservation[] }>();
  const [note, setNote] = useState("");
  const backup = useMemo(() => planBackup(state), [state]);
  const cycle = backup.cycles[0]?.slots ?? [];
  const withdrawn = state.original.state === "closed";

  function withdraw() {
    setState(withdrawOriginal(state));
    setApprovals([]);
    setNote("Original withdrawn. The backup can now be offered.");
  }
  function approve(holder: string) {
    const approval = approveReplacement(state, cycle).find(item => item.holder === holder);
    if (!approval || !withdrawn) return;
    setApprovals(current => current.some(item => item.holder === holder) ? current : [...current, approval]);
    setNote("Practice approval recorded for this replacement only.");
  }
  function settle() {
    const done = settlePractice(state, cycle, approvals);
    if ("refusal" in done) return setNote("Practice settlement blocked: " + done.refusal);
    setReceipt({ moved: done.moved, unchanged: done.unchanged, roster: done.roster });
    setNote("Settled in practice. Nothing was sent.");
  }

  return <section className="panel narrow" aria-labelledby="practice-title">
    <a className="text-action" href="/">← Back to SlotSwitch</a>
    <p className="notice"><strong>Practice rehearsal.</strong> Fictional bookings. Approvals and results are simulated in this browser. No wallet or Onyx activity.</p>
    <h1 id="practice-title">Rehearse a recovery</h1>
    <p>The four-team exchange exists, three of four teams approved, and one team cannot move. Walk the same path the product takes before you touch real bookings.</p>

    <ol className="practice-steps">
      <li>
        <h2>1. Review the original exchange</h2>
        <p>{withdrawn ? "The original exchange is closed. It can no longer settle." : "Three of four teams approved. The exchange is still open, so the backup stays a draft."}</p>
        <p><strong>Backup state: {backup.state}</strong> — {backup.rescued} requests recoverable with {backup.cycles[0]?.helpers ?? 0} helper. Invitation is not offered while the original can settle.</p>
      </li>
      <li>
        <h2>2. Withdraw the original</h2>
        <p>Withdraw the original in practice to make the backup available. No live booking will change.</p>
        <button type="button" className="button secondary" onClick={withdraw} disabled={withdrawn}>{withdrawn ? "Original withdrawn" : "Withdraw the original"}</button>
      </li>
      <li>
        <h2>3. Offer the replacement</h2>
        <p>{withdrawn ? "The backup is ready: three teams recover with one helper, and the team that cannot move keeps its booking." : "Withdraw the original first. A backup cannot be offered while it can still settle."}</p>
        <p><strong>Backup state: {backup.state}</strong>{cycle.length ? " — cycle " + cycle.map(s => "#" + s.id).join(" → ") : ""}</p>
      </li>
      <li>
        <h2>4. Fresh approvals only</h2>
        <p>Old approvals do not carry over. Review each team’s new appointment and act as that team to approve it in practice.</p>
        {withdrawn && <ul>{cycle.map((slot, index) => {
          const target = cycle[(index + 1) % cycle.length];
          const approved = approvals.some(item => item.holder === slot.holder);
          return <li key={slot.id}><p><strong>{slot.alias}</strong>: booking #{slot.id} → #{target.id} across {slot.issuer === target.issuer ? "the same desk" : "the other desk"}.</p>
            <button type="button" className="button secondary" onClick={() => approve(slot.holder)} disabled={approved || Boolean(receipt)}>{approved ? slot.alias + " approved" : "Approve as " + slot.alias}</button></li>;
        })}</ul>}
        <button type="button" className="button secondary" onClick={settle} disabled={!cycle.length || approvals.length !== cycle.length || Boolean(receipt)}>Settle in practice</button>
        <p className="caption">{approvals.length} of {cycle.length} practice approvals recorded for plan #2.</p>
      </li>
    </ol>
    {note && <p className="notice" role="status">{note}</p>}
    {receipt && <>
      <h2>Practice receipt</h2>
      <p>{money(receipt.moved)} bookings moved, {money(receipt.unchanged)} unchanged.</p>
      <ul>{receipt.roster.filter(s => s.revision > 1).map(s => <li key={s.id}>#{s.id} {s.alias} → {s.holder.slice(0, 12)}… revision {s.revision}</li>)}</ul>
      <p className="caption">Simulated result, not a settlement receipt from Onyx.</p>
    </>}
    <p><button type="button" className="button secondary" onClick={() => { setState(startPractice()); setApprovals([]); setReceipt(undefined); setNote("Practice reset."); }}>Reset practice</button></p>
  </section>;
}
