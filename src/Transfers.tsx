import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  blockLink, deadlineTime, hasBookingCalendars, readClinic, readRoster, readTip, shortAddress, TRANSFER_REALM, versionForRealm,
  type Clinic, type Reservation, type Tip,
} from "./chain.ts";
import {
  readTransfer, readTransferReceipt, type Transfer, type TransferLeg, type TransferReceipt, type TransferRole,
} from "./transferChain.ts";
import type { Wallet } from "./wallet.ts";
import { clinicHref as linkToClinic, clinicLabel, realmPrefix, transferRoot } from "./routes.ts";
import "./transfers.css";

type ClinicHref = (id: number) => string;
type TransferProps = { id?: number; wallet: Wallet; refresh: number; realm?: string; readOnly?: boolean };
type ClinicPair = { clinics: [Clinic, Clinic]; rosters: [Reservation[], Reservation[]]; tip: Tip };
type Lookup = { from: number; to: number };
type TransferSnapshot = { transfer: Transfer; tip: Tip; receipt?: TransferReceipt; receiptError?: string };

const roles: Record<TransferRole, string> = {
  0: "Booking holder",
  1: "Booking holder",
  2: "Issuing desk",
  3: "Issuing desk",
};

const stateLabels = {
  open: "Open", blocked: "Schedule conflict", stale: "Booking changed", expired: "Expired", withdrawn: "Withdrawn",
  canceled: "Canceled", settled: "Settled", closed: "Transfer unavailable",
};

const stateNotes = {
  open: "Each booking holder and both issuing desks must approve. Any participant can settle after the final approval.",
  blocked: "A schedule conflict is blocking settlement. Participants can still revoke an approval.",
  stale: "At least one booking no longer matches the proposal. Review the current rosters before proposing another transfer.",
  expired: "The approval window ended. Review the current rosters to propose another transfer.",
  withdrawn: "The proposing holder withdrew the proposal.",
  canceled: "An issuing desk canceled the proposal.",
  settled: "Both appointments changed holder in the same confirmed transaction.",
  closed: "Check the transfer ID or ask the proposer for the share link.",
};

const transferHref = (id: number, realm: string) => `${transferRoot(realm)}/${id}`;

function positiveId(input: string) {
  const trimmed = input.trim();
  const result = Number(trimmed);
  return /^[1-9]\d*$/.test(trimmed) && Number.isSafeInteger(result) ? result : undefined;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Onyx could not load the transfer.";
}

async function loadPair({ from, to }: Lookup, realm: string): Promise<ClinicPair> {
  const [source, target, first, second, tip] = await Promise.all([
    readClinic(from, realm), readClinic(to, realm),
    readRoster(from, realm), readRoster(to, realm), readTip(),
  ]);
  return { clinics: [source, target], rosters: [first, second], tip };
}

async function loadTransfer(id: number, realm: string): Promise<TransferSnapshot> {
  const [transfer, tip] = await Promise.all([readTransfer(id, realm), readTip()]);
  if (transfer.state !== "settled") return { transfer, tip };
  try {
    const receipt = await readTransferReceipt(id, realm);
    if (receipt.id !== id || receipt.height < 1) throw new Error("Onyx returned an unexpected transfer receipt.");
    return { transfer, tip, receipt };
  } catch (error) {
    return { transfer, tip, receiptError: errorMessage(error) };
  }
}

function eligibleAppointments(rows: Reservation[], now: number) {
  return rows.filter(row => row.active && row.start > now);
}

function transferDeadline(pair: ClinicPair, from: Reservation, to: Reservation) {
  return Math.min(pair.clinics[0].cutoff, pair.clinics[1].cutoff, from.start - 1, to.start - 1, pair.tip.time + 86_400);
}

function pairIssue(pair: ClinicPair, from: Reservation, to: Reservation, expiry: number, realm: string) {
  const [source, target] = pair.clinics;
  if (!source.accepted || !target.accepted) return "Both clinics must be accepted by their desks.";
  if (!from.holder || (!to.holder && !hasBookingCalendars(realm))) return "Choose an occupied booking to offer.";
  if (from.holder === to.holder) return "Choose bookings with different holders.";
  if (from.issuer === to.issuer) return "Choose appointments issued by different desks.";
  if ((to.holder && !source.teams.some(team => team.address === to.holder)) ||
      !target.teams.some(team => team.address === from.holder)) {
    return "Each holder must be enrolled at the clinic they want to move to.";
  }
  if ((to.holder && pair.rosters[0].some(row => row.active && row.holder === to.holder)) ||
      pair.rosters[1].some(row => row.active && row.holder === from.holder)) {
    return "Each holder needs to have no active booking at the clinic they want to move to.";
  }
  if (expiry <= pair.tip.time || expiry > transferDeadline(pair, from, to)) {
    return "This approval deadline has passed or the clinic cutoff moved. Review both bookings again.";
  }
}

function previewLeg(clinic: Clinic, outgoing: Reservation, incoming: Reservation): TransferLeg {
  const alias = clinic.teams.find(team => team.address === incoming.holder)?.alias ?? "";
  return { clinic: clinic.id, before: outgoing, after: { ...outgoing, holder: incoming.holder, alias, revision: outgoing.revision + 1 } };
}

function unchanged(rows: Reservation[], expected: Reservation, now: number) {
  return rows.find(row => row.id === expected.id && row.revision === expected.revision &&
    row.holder === expected.holder && row.issuer === expected.issuer && row.start === expected.start &&
    row.active && row.start > now);
}

function TransferLookup({ realm }: { realm: string }) {
  const [input, setInput] = useState("");
  const [invalid, setInvalid] = useState(false);

  function open(event: FormEvent) {
    event.preventDefault();
    const id = positiveId(input);
    if (id) window.location.assign(transferHref(id, realm));
    else setInvalid(true);
  }

  return <aside className="panel transfer-lookup">
    <h2>Open a transfer</h2>
    <form className="form" onSubmit={open}>
      <label htmlFor="transfer-lookup-id">Transfer ID</label>
      <input id="transfer-lookup-id" type="text" inputMode="numeric" value={input}
        aria-invalid={invalid || undefined} aria-describedby={invalid ? "transfer-lookup-error" : undefined}
        onChange={event => { setInput(event.target.value); setInvalid(false); }} required />
      {invalid && <p id="transfer-lookup-error" className="form-message" role="alert">Enter a whole transfer ID greater than zero.</p>}
      <button className="button secondary" type="submit">Open transfer</button>
    </form>
  </aside>;
}

function BookingPicker({ clinic, rows, selection, select, index, clinicHref, empty, disabled, realm }: {
  clinic: Clinic; rows: Reservation[]; selection?: Reservation; select: (row?: Reservation) => void;
  index: 0 | 1; clinicHref: ClinicHref; empty: string; disabled: boolean; realm: string;
}) {
  const id = `transfer-booking-${index}`;
  const available = rows.some(row => row.id === selection?.id && row.revision === selection.revision);
  return <div className="transfer-booking">
    <div className="transfer-clinic-label">
      <label htmlFor={id}>{index === 0 ? "Your booking" : hasBookingCalendars(realm) ? "Destination appointment" : "Their booking"}</label>
      <a href={clinicHref(clinic.id)}>{clinicLabel(clinic.id, realm)}</a>
    </div>
    <select id={id} disabled={disabled || !rows.length || !clinic.accepted} value={available ? String(selection?.id) : ""}
      aria-describedby={`${id}-help`}
      onChange={event => select(rows.find(row => String(row.id) === event.target.value))}>
      <option value="">{clinic.accepted ? "Choose a booking" : "Clinic awaiting desk acceptance"}</option>
      {rows.map(row => <option key={row.id} value={row.id}>
        {row.holder ? row.alias || shortAddress(row.holder) : "Open appointment"} · {deadlineTime(row.start)} · #{row.id}
      </option>)}
    </select>
    <p className="caption" id={`${id}-help`}>{selection && !available ? "That booking changed. Pick an appointment again." :
      !rows.length ? empty : selection ? `Booking #${selection.id}, revision ${selection.revision}` :
      "Only active appointments with a future start appear here."}</p>
  </div>;
}

function BookingOutcome({ leg, clinicHref, realm, settled = false }: { leg: TransferLeg; clinicHref: ClinicHref; realm: string; settled?: boolean }) {
  const { clinic, before, after } = leg;
  return <article className="transfer-outcome">
    <div className="transfer-clinic-label">
      <a href={clinicHref(clinic)}>{clinicLabel(clinic, realm)} <span aria-hidden="true">↗</span></a>
      <span className="caption">Booking #{before.id}</span>
    </div>
    <h3>{deadlineTime(before.start)}</h3>
    <p className="caption">Issued by <span title={before.issuer}>{shortAddress(before.issuer)}</span></p>
    <dl className="transfer-holder-list">
      <div><dt>{settled ? "Previous holder" : "Proposed from"}</dt><dd title={before.holder}>{before.holder ? before.alias || shortAddress(before.holder) : "Open appointment"}</dd></div>
      <div><dt>{settled ? "Holder at settlement" : "Proposed to"}</dt><dd title={after.holder}>{after.holder ? after.alias || shortAddress(after.holder) : "Open appointment"}</dd></div>
    </dl>
    <p className="caption">Revision {before.revision} <span aria-label="to">→</span> {after.revision}</p>
  </article>;
}

function CreateTransfer({ wallet, refresh, clinicHref, realm }: { wallet: Wallet; refresh: number; clinicHref: ClinicHref; realm: string }) {
  const [fromInput, setFromInput] = useState(() => new URLSearchParams(window.location.search).get("clinic") ?? "");
  const [toInput, setToInput] = useState("");
  const [lookup, setLookup] = useState<Lookup>();
  const [pair, setPair] = useState<ClinicPair>();
  const [from, setFrom] = useState<Reservation>();
  const [to, setTo] = useState<Reservation>();
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [lookupError, setLookupError] = useState("");
  const [pairError, setPairError] = useState("");
  const [actionError, setActionError] = useState("");
  const [createdId, setCreatedId] = useState<number>();
  const [reviewExpiry, setReviewExpiry] = useState<number>();

  useEffect(() => {
    if (!lookup) return;
    let active = true;
    setLoading(true);
    loadPair(lookup, realm).then(result => {
      if (!active) return;
      setPair(result);
      setPairError("");
    }).catch(error => {
      if (active) setPairError(errorMessage(error));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [lookup, refresh, attempt, realm]);

  function clearLookup() {
    setLookup(undefined);
    setLookupError("");
    setPairError("");
    setActionError("");
    setPair(undefined);
    setFrom(undefined);
    setTo(undefined);
    setCreatedId(undefined);
    setLoading(false);
  }

  function find(event: FormEvent) {
    event.preventDefault();
    const source = positiveId(fromInput);
    const target = positiveId(toInput);
    if (!source || !target || source === target) {
      setLookupError("Enter two different clinic IDs greater than zero.");
      return;
    }
    setLookupError("");
    setPairError("");
    setActionError("");
    setLoading(true);
    setPair(undefined);
    setFrom(undefined);
    setTo(undefined);
    setCreatedId(undefined);
    setLookup({ from: source, to: target });
  }

  const address = wallet.account?.address;
  const rowsFrom = pair ? eligibleAppointments(pair.rosters[0], pair.tip.time)
    .filter(row => row.holder && (!address || row.holder === address)) : [];
  const rowsTo = pair ? eligibleAppointments(pair.rosters[1], pair.tip.time) : [];
  const expiry = pair && from && to ? transferDeadline(pair, from, to) : 0;
  const issue = pair && from && to ? pairIssue(pair, from, to, expiry, realm) : undefined;
  const selectionCurrent = Boolean(pair && from && to &&
    unchanged(rowsFrom, from, pair.tip.time) && unchanged(rowsTo, to, pair.tip.time));
  const canPropose = selectionCurrent && from?.holder === address && !issue &&
    wallet.ready && !loading && !checking && !pairError && createdId === undefined;

  async function propose() {
    if (!canPropose || !lookup || !from || !to) return;
    setChecking(true);
    setReviewExpiry(expiry);
    setActionError("");
    try {
      const fresh = await loadPair(lookup, realm);
      setPair(fresh);
      const source = unchanged(fresh.rosters[0], from, fresh.tip.time);
      const target = unchanged(fresh.rosters[1], to, fresh.tip.time);
      if (!source || !target || source.holder !== address) {
        setActionError("A selected booking changed. Review the latest clinic rosters and choose again.");
        return;
      }
      const reason = pairIssue(fresh, source, target, expiry, realm);
      if (reason) {
        setActionError(reason);
        return;
      }
      const result = await wallet.send("ProposeTransfer", [
        lookup.from, source.id, source.revision, lookup.to, target.id, target.revision, expiry,
      ], "Transfer proposal", undefined, realm);
      if (result?.returnID) setCreatedId(result.returnID);
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setChecking(false);
      setReviewExpiry(undefined);
    }
  }

  return <>
    <header className="page-head transfer-page-head">
      <div>
        <h1>Cross-clinic transfers</h1>
        <p className="muted">{hasBookingCalendars(realm) ? "Swap bookings or move to an open appointment. The holders and both issuing desks approve the exact change." :
          "Exchange bookings across two clinics with approval from both holders and both issuing desks."}</p>
      </div>
      <a className="button secondary" href={realmPrefix(realm) + "/new"}>Create a transfer-ready clinic</a>
    </header>
    <div className="transfer-layout">
      <section className="panel">
        <h2>Find the two clinics</h2>
        <p className="muted">Use V{versionForRealm(realm)} clinic numbers. Each incoming holder must be enrolled at the destination.</p>
        <form className="form" onSubmit={find}>
          <div className="transfer-grid">
            <label>Your clinic ID
              <input type="text" inputMode="numeric" value={fromInput} required disabled={checking}
                aria-describedby={lookupError ? "transfer-clinic-error" : undefined} aria-invalid={Boolean(lookupError) || undefined}
                onChange={event => { setFromInput(event.target.value); clearLookup(); }} />
            </label>
            <label>Their clinic ID
              <input type="text" inputMode="numeric" value={toInput} required disabled={checking}
                aria-describedby={lookupError ? "transfer-clinic-error" : undefined} aria-invalid={Boolean(lookupError) || undefined}
                onChange={event => { setToInput(event.target.value); clearLookup(); }} />
            </label>
          </div>
          {lookupError && <p className="form-message" id="transfer-clinic-error" role="alert">{lookupError}</p>}
          <button className="button secondary" type="submit" disabled={loading || checking}>
            {loading ? "Loading bookings…" : "Find bookings"}
          </button>
        </form>
        {pairError && <p className="notice error" role="alert">{pairError}</p>}
        {pair && <section className="transfer-bookings" aria-labelledby="transfer-choose">
          <div className="transfer-panel-head">
            <h2 id="transfer-choose">Choose the exchange</h2>
            <button type="button" className="button secondary" disabled={loading || checking}
              onClick={() => setAttempt(value => value + 1)}>Refresh bookings</button>
          </div>
          {(!pair.clinics[0].accepted || !pair.clinics[1].accepted) &&
            <p className="notice">Both clinic desks must accept each clinic before holders can transfer bookings.</p>}
          <div className="transfer-grid">
            <BookingPicker clinic={pair.clinics[0]} rows={rowsFrom} selection={from} index={0} clinicHref={clinicHref} realm={realm}
              disabled={checking || loading}
              select={row => { setFrom(row); setActionError(""); setCreatedId(undefined); }}
              empty={address ? "This wallet has no active upcoming booking here." : "No active upcoming bookings here."} />
            <BookingPicker clinic={pair.clinics[1]} rows={rowsTo} selection={to} index={1} clinicHref={clinicHref} realm={realm}
              disabled={checking || loading}
              select={row => { setTo(row); setActionError(""); setCreatedId(undefined); }} empty="No active upcoming bookings here." />
          </div>
          {selectionCurrent && from && to && (issue ? <p className="notice">{issue}</p> : <>
            <div className="transfer-grid transfer-preview" aria-label="Proposed booking changes">
              <BookingOutcome leg={previewLeg(pair.clinics[0], from, to)} clinicHref={clinicHref} realm={realm} />
              <BookingOutcome leg={previewLeg(pair.clinics[1], to, from)} clinicHref={clinicHref} realm={realm} />
            </div>
            <div className="transfer-deadline">
              <strong>Approve and settle before</strong>
              <span>{deadlineTime(reviewExpiry ?? expiry)}</span>
            </div>
          </>)}
          {actionError && <p className="notice error" role="alert">{actionError}</p>}
          <div className="button-row transfer-actions">
            {!address && <button type="button" className="button secondary" onClick={() => void wallet.connect()}>Connect wallet</button>}
            <button className="button primary" type="button" disabled={!canPropose} onClick={() => void propose()}>
              {checking ? "Checking both bookings…" : "Propose transfer"}
            </button>
          </div>
          {!address && <p className="caption">Connect the wallet holding the booking you want to give.</p>}
        </section>}
      </section>
      <TransferLookup realm={realm} />
    </div>
  </>;
}

function TransferDetail({ id, wallet, refresh, clinicHref, realm, readOnly }: {
  id: number; wallet: Wallet; refresh: number; clinicHref: ClinicHref; realm: string; readOnly: boolean;
}) {
  const [snapshot, setSnapshot] = useState<TransferSnapshot>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [confirm, setConfirm] = useState<"WithdrawTransfer" | "CancelTransfer">();
  const requestSerial = useRef(0);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function reload() {
      const request = ++requestSerial.current;
      try {
        const result = await loadTransfer(id, realm);
        if (!active) return;
        if (request === requestSerial.current) {
          setSnapshot(result);
          setError("");
        }
        if (result.transfer.state === "open" || result.transfer.state === "blocked" || result.receiptError) timer = setTimeout(reload, 12_000);
      } catch (failure) {
        if (!active) return;
        if (request === requestSerial.current) setError(errorMessage(failure));
        timer = setTimeout(reload, 12_000);
      }
    }
    void reload();
    return () => { active = false; clearTimeout(timer); };
  }, [id, refresh, attempt, realm]);

  async function copy() {
    const url = new URL(transferHref(id, realm), window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setShowLink(true);
    }
  }

  const transfer = snapshot?.transfer;
  const expiryReached = Boolean(snapshot && transfer && snapshot.tip.time >= transfer.expiry);
  const state = (transfer?.state === "open" || transfer?.state === "blocked") && expiryReached ? "expired" : transfer?.state;
  const isVacancyMove = hasBookingCalendars(realm) && transfer?.legs.length === 2 && !transfer.legs[1].before.holder;
  const stateNote = isVacancyMove && state === "settled" ?
    "The holder moved to the open appointment. Their original appointment became available in the same transaction." :
    state ? stateNotes[state] : undefined;
  const address = wallet.account?.address;
  const own = transfer?.participants.filter(participant => participant.account === address) ?? [];
  const approved = transfer?.participants.filter(participant => participant.approved).length ?? 0;
  const actionable = !readOnly && (state === "open" || state === "blocked");
  const canAct = wallet.ready && own.length > 0 && actionable && !checking && !error;
  const isProposer = transfer?.proposer === address;
  const isDesk = own.some(participant => participant.role === 2 || participant.role === 3);

  async function act(action: "ApproveTransfer" | "SettleTransfer" | "WithdrawTransfer" | "CancelTransfer",
    description: string, role?: TransferRole, seenApproval?: boolean) {
    if (!canAct) return;
    setChecking(true);
    setConfirm(undefined);
    const request = ++requestSerial.current;
    try {
      const latest = await loadTransfer(id, realm);
      if (request === requestSerial.current) setSnapshot(latest);
      const current = latest.transfer;
      const canChangeConsent = action === "WithdrawTransfer" || action === "CancelTransfer" ||
        (action === "ApproveTransfer" && seenApproval);
      if ((current.state !== "open" && !(current.state === "blocked" && canChangeConsent)) || latest.tip.time >= current.expiry) return;
      const participant = current.participants.find(item => item.role === role);
      if (role !== undefined && (!participant || participant.account !== address || participant.approved !== seenApproval)) return;
      if (action === "SettleTransfer" && (!current.participants.every(item => item.approved) ||
          !current.participants.some(item => item.account === address))) return;
      if (action === "WithdrawTransfer" && current.proposer !== address) return;
      if (action === "CancelTransfer" && !current.participants.some(item => item.role >= 2 && item.account === address)) return;
      await wallet.send(action, role === undefined ? [id] : [id, role, !seenApproval], description, undefined, realm);
    } catch (failure) {
      if (request === requestSerial.current) setError(errorMessage(failure));
    } finally {
      setChecking(false);
    }
  }

  return <>
    <header className="page-head transfer-page-head">
      <div>
        <a href={transferRoot(realm)} className="caption">← Cross-clinic transfers</a>
        <h1>Transfer #{id}</h1>
        {stateNote && <p className="muted">{stateNote}</p>}
      </div>
      <div className="button-row">
        <button type="button" className="button secondary" disabled={checking}
          onClick={() => setAttempt(value => value + 1)}>Refresh</button>
        {transfer && state !== "closed" && <button type="button" className="button secondary" onClick={() => void copy()}>
          Copy transfer link
        </button>}
      </div>
    </header>
    {copied && <p role="status" className="notice">Transfer link copied.</p>}
    {showLink && <label className="transfer-share">Share this transfer link
      <input readOnly value={new URL(transferHref(id, realm), window.location.origin).href} onFocus={event => event.target.select()} />
    </label>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {!transfer && !error && <p className="notice" role="status">Loading transfer from Onyx…</p>}
    {transfer && state && <div className="transfer-layout">
      <section className="panel">
        <div className="transfer-panel-head">
          <h2>{state === "settled" ? "Settlement receipt" : "Appointment exchange"}</h2>
          <span className={`tag${state === "settled" ? " confirmed" : ""}`}>{stateLabels[state]}</span>
        </div>
        {(state === "open" || state === "blocked") && <p className="transfer-time muted">Approval cutoff <strong>{deadlineTime(transfer.expiry)}</strong></p>}
        {snapshot?.receipt && <p className="transfer-time muted">
          Settled {deadlineTime(snapshot.receipt.time)} · <a href={blockLink(snapshot.receipt.height)} target="_blank" rel="noreferrer">
            Block {snapshot.receipt.height.toLocaleString()}
          </a>
        </p>}
        {snapshot?.receiptError && <p className="notice error" role="alert">Onyx confirmed settlement. Receipt unavailable. {snapshot.receiptError}</p>}
        <div className="transfer-grid">
          {(snapshot?.receipt?.legs ?? transfer.legs).map(leg =>
            <BookingOutcome key={leg.clinic} leg={leg} clinicHref={clinicHref} realm={realm} settled={Boolean(snapshot?.receipt)} />)}
        </div>
      </section>
      {state !== "closed" && <section className="panel transfer-approvals">
        <div className="transfer-panel-head">
          <h2>Approvals</h2>
          <span className="tag">{approved} of {transfer.participants.length} approved</span>
        </div>
        <ul className="transfer-roles">
          {transfer.participants.map(participant => {
            const isOwn = participant.account === address;
            const verb = participant.approved ? "Revoke" : "Approve";
            const clinic = transfer.legs[participant.role % 2].clinic;
            const label = `${roles[participant.role]} at clinic #${clinic}`;
            return <li key={participant.role}>
              <div>
                <strong>{label}</strong>
                <div className="caption" title={participant.account}>
                  {shortAddress(participant.account)}{isOwn && " · Your wallet"}
                </div>
              </div>
              {actionable && isOwn && (state === "open" || participant.approved) ? <button type="button" className="button secondary" disabled={!canAct}
                aria-label={`${verb} as ${label.toLowerCase()}`}
                onClick={() => void act("ApproveTransfer", participant.approved ? "Revoke approval" : "Approve transfer",
                  participant.role, participant.approved)}>
                {verb}
              </button> : <span className={`tag${participant.approved ? " confirmed" : ""}`}>{participant.approved ? "Approved" : "Waiting"}</span>}
            </li>;
          })}
        </ul>
        {actionable && <div className="transfer-actions">
          {!address && <button type="button" className="button secondary" onClick={() => void wallet.connect()}>Connect wallet</button>}
          {address && own.length === 0 && <p className="caption">Only the approval roles listed above can take action.</p>}
          {own.length > 0 && state === "open" && <>
            <button type="button" className="button primary" disabled={!canAct || approved !== transfer.participants.length}
              onClick={() => void act("SettleTransfer", "Settle transfer")}>
              Settle both bookings
            </button>
            {approved !== transfer.participants.length && <p className="caption">All listed approvals are required before settlement.</p>}
          </>}
          <div className="button-row">
            {isProposer && <button type="button" className="button secondary" disabled={!canAct}
              onClick={() => setConfirm("WithdrawTransfer")}>Withdraw proposal</button>}
            {isDesk && <button type="button" className="button secondary" disabled={!canAct}
              onClick={() => setConfirm("CancelTransfer")}>Cancel as issuing desk</button>}
          </div>
          {confirm && <div className="transfer-confirm">
            <p>{confirm === "WithdrawTransfer" ? "Withdraw this proposal?" : "Cancel this proposal?"} Both bookings will stay with their current holders.</p>
            <div className="button-row">
              <button type="button" className="button danger" disabled={!canAct}
                onClick={() => void act(confirm, confirm === "WithdrawTransfer" ? "Withdraw transfer" : "Cancel transfer")}>
                {confirm === "WithdrawTransfer" ? "Confirm withdrawal" : "Confirm cancellation"}
              </button>
              <button type="button" className="button secondary" onClick={() => setConfirm(undefined)}>Keep proposal</button>
            </div>
          </div>}
        </div>}
      </section>}
    </div>}
  </>;
}

export function Transfers({ id, wallet, refresh, realm = TRANSFER_REALM, readOnly = false }: TransferProps) {
  const clinicHref = (clinic: number) => linkToClinic(clinic, realm);
  return <div className="transfer-view">
    {id !== undefined ? <TransferDetail key={`${realm}:${id}`} id={id} wallet={wallet} refresh={refresh} clinicHref={clinicHref}
      realm={realm} readOnly={readOnly} /> : readOnly ? <TransferLookup realm={realm} /> :
      <CreateTransfer wallet={wallet} refresh={refresh} clinicHref={clinicHref} realm={realm} />}
  </div>;
}
