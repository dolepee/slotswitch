import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { NETWORK, REALM, TRANSFER_REALM, blockLink, deadlineTime, evaluate, hasBookingCalendars, hasBookingConfirmation, hasRecoveryWorkspace, localTime, parseReservation, readBookingConfirmed, readClinic, readProposal, readReceipt, readRecoverySchedule, readRoster, readRosterWithConfirmations, readTip, shortAddress } from "./chain.ts";
import type { Clinic, Proposal, Receipt, Reservation, RosterReservation } from "./chain.ts";
import { clinicHref, clinicLabel, proposalHref, transferRoot } from "./routes.ts";
import { ReceiptApprovals } from "./ReceiptApprovals.tsx";
import { recoveryHandoffHref, recoveryStatusHref } from "./Recovery.status.ts";
import { RecoveryTeamSummary } from "./RecoveryWorkspace.tsx";
import { addressPattern, lastProposal, proposalStoragePrefix } from "./wallet.ts";
import type { Wallet } from "./wallet.ts";
import { BulkSetup } from "./BulkSetup.tsx";

type PendingMember = { id: number; address: string; alias: string; proposer: string };
type ClinicData = {
  clinic: Clinic; roster: RosterReservation[]; chainTime: number; proposal?: Proposal; receipt?: Receipt; pendingMembers: PendingMember[];
};

export { clinicHref, proposalHref } from "./routes.ts";
const zoned = (value: FormDataEntryValue | null) => Math.floor(Date.parse(String(value) + ":00+01:00") / 1000);
const deskLabel = (clinic: Clinic, issuer: string) => issuer === clinic.issuers[0] ? "Desk A" : "Desk B";

async function readPendingMembers(id: number, realm: string): Promise<PendingMember[]> {
  const records = await evaluate(`PendingMembers(${id})`, realm);
  if (records === null) return [];
  if (!Array.isArray(records)) throw new Error("Onyx returned an invalid enrollment list.");
  return records.map(record => {
    if (!Array.isArray(record)) throw new Error("Onyx returned an invalid enrollment.");
    const [id, address, alias, proposer] = record;
    if (typeof id !== "number" || typeof address !== "string" || typeof alias !== "string" || typeof proposer !== "string") {
      throw new Error("Onyx returned an invalid enrollment.");
    }
    return { id, address, alias, proposer };
  });
}

export function NewClinic({ wallet, realm = REALM }: { wallet: Wallet; realm?: string }) {
  const [message, setMessage] = useState("");
  const [checkingTime, setCheckingTime] = useState(false);
  const checkingTimeRef = useRef(false);
  const liveRecovery = hasRecoveryWorkspace(realm);
  const [realmCheck, setRealmCheck] = useState(realm === REALM ? "" : "Checking the clinic realm on Onyx.");
  useEffect(() => {
    if (realm === REALM) return;
    let active = true;
    async function check() {
      try {
        await evaluate("Transfer(0)", realm);
        if (active) setRealmCheck("");
      } catch (reason) {
        if (active) setRealmCheck(reason instanceof Error ? reason.message : "The clinic realm is unavailable.");
      }
    }
    void check();
    const poll = window.setInterval(check, 15000);
    return () => { active = false; window.clearInterval(poll); };
  }, [realm]);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (realmCheck || !wallet.ready || checkingTimeRef.current) return;
    setMessage("");
    const values = new FormData(event.currentTarget);
    const address = String(values.get("desk")).trim();
    if (!addressPattern.test(address)) {
      setMessage("Enter the second desk’s Onyx address.");
      return;
    }
    if (address === wallet.account?.address) {
      setMessage("Use an independent address for the second desk.");
      return;
    }
    const start = zoned(values.get("start"));
    const end = zoned(values.get("end"));
    const cutoff = zoned(values.get("cutoff"));
    if (![start, end, cutoff].every(Number.isSafeInteger) || cutoff > (liveRecovery ? end : start) ||
        end - start < 900 || end - start > 86400) {
      setMessage(liveRecovery ?
        "Choose a future clinic lasting between 15 minutes and one day, with a future cutoff at or before the end." :
        "Choose a future cutoff at or before the start and a clinic lasting between 15 minutes and one day.");
      return;
    }
    checkingTimeRef.current = true;
    setCheckingTime(true);
    try {
      const tip = await readTip().catch(() => undefined);
      if (!tip) {
        setMessage("Could not verify the current Onyx time. Keep your selections and choose Create draft to retry.");
        return;
      }
      if (start <= tip.time || cutoff <= tip.time) {
        setMessage("Choose a clinic start and cutoff after the current Onyx time.");
        return;
      }
      const result = await wallet.send("Create", [address, start, end, cutoff], "Clinic draft");
      if (result && !result.returnID) setMessage("Draft confirmed. Open its clinic number from the transaction result.");
    } finally {
      checkingTimeRef.current = false;
      setCheckingTime(false);
    }
  }
  return <section className="panel narrow">
    <p className="kicker">DESK SETUP</p>
    <h1>{realm === TRANSFER_REALM ? "Create a transfer clinic" : "Create a clinic"}</h1>
    <p className="muted">Invite the second desk and set the window for your appointments. Times are in WAT.</p>
    {wallet.creation?.kind === "clinic" ? <p className="muted">Open the confirmed clinic to enroll teams.</p> :
      <form className="form" onSubmit={create}>
        <p className="caption">Desk A creates the draft and Desk B accepts it. Fund both wallets with test GNOT for fees and storage deposits. <a href="https://faucet.gno.land/" target="_blank" rel="noreferrer">Get test GNOT on Onyx</a>.</p>
        <label>Second desk’s Onyx address<input name="desk" required autoComplete="off" placeholder="g1…" aria-describedby={message ? "create-message" : undefined} /></label>
        <div className="form-row">
          <label>Clinic starts<input type="datetime-local" name="start" required /></label>
          <label>Clinic ends<input type="datetime-local" name="end" required /></label>
        </div>
        <label>Exchange cutoff<input type="datetime-local" name="cutoff" required /></label>
        {liveRecovery && <p className="caption">You can keep exchanges open during the clinic. Teams can move only appointments that haven’t started.</p>}
        {message && <p id="create-message" role="status" className="form-message">{message}</p>}
        {realmCheck && <p role="status" className="muted">{realmCheck}</p>}
        <div className="button-row clinic-setup-connect">
          <button className="button primary" disabled={!wallet.ready || Boolean(realmCheck) || checkingTime}>
            {checkingTime && !wallet.busy ? "Checking Onyx time…" : "Create draft"}
          </button>
          {wallet.account?.chainId !== NETWORK && <button className="button secondary" type="button" onClick={wallet.connect} disabled={wallet.busy}>
            {wallet.account ? "Reconnect Adena on Onyx" : "Connect Adena to create"}
          </button>}
        </div>
      </form>}
  </section>;
}

export function ClinicPage({ id, proposalId, refresh, wallet, realm = REALM, readOnly = false }: {
  id: number; proposalId?: number; refresh: number; wallet: Wallet; realm?: string; readOnly?: boolean;
}) {
  const [data, setData] = useState<ClinicData>();
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [retry, setRetry] = useState(0);
  const supportsConfirmation = hasBookingConfirmation(realm);
  useEffect(() => {
    let alive = true;
    let poll: number;
    async function read() {
      try {
        const rosterRead = supportsConfirmation && !proposalId
          ? readRosterWithConfirmations(id, realm).catch(() => readRoster(id, realm)) : readRoster(id, realm);
        const [clinic, roster, proposal, tip, pendingMembers] = await Promise.all([
          readClinic(id, realm), rosterRead, proposalId ? readProposal(id, proposalId, realm) : undefined, readTip(),
          hasBookingCalendars(realm) && !proposalId ? readPendingMembers(id, realm) : [],
        ]);
        const receipt = proposal?.state === "settled" ? await readReceipt(id, proposal.id, realm) : undefined;
        if (alive) { setData({ clinic, roster, chainTime: tip.time, proposal, receipt, pendingMembers }); setError(""); }
      } catch (reason) {
        if (alive) setError(reason instanceof Error ? reason.message : "Onyx could not load this clinic.");
      }
      if (alive) poll = window.setTimeout(read, 15000);
    }
    void read();
    return () => { alive = false; window.clearTimeout(poll); };
  }, [id, proposalId, refresh, realm, retry, supportsConfirmation]);

  if (!data) return <section className="panel narrow" aria-live="polite">
    <h1>{error ? "Clinic unavailable" : "Opening clinic"}</h1>
    <p className="muted">{error || "Reading the confirmed roster on Onyx."}</p>
    {error && <button type="button" className="button secondary" onClick={() => setRetry(value => value + 1)}>Retry Onyx read</button>}
  </section>;
  const { clinic, roster, chainTime, proposal, receipt, pendingMembers } = data;
  const deskFilter = new URLSearchParams(location.search).get("desk");
  const deskIndex = deskFilter === "a" ? 0 : deskFilter === "b" ? 1 : undefined;
  const appointments = roster.filter(item => deskIndex === undefined || item.issuer === clinic.issuers[deskIndex])
    .sort((left, right) => left.start - right.start || left.id - right.id);
  const confirmationsUnavailable = supportsConfirmation && appointments.some(item =>
    item.active && item.holder && (error || item.holderConfirmed === undefined));
  const address = wallet.account?.address;
  const myBooking = roster.find(item => item.active && item.holder === address);
  const isDesk = Boolean(address && clinic.issuers.includes(address));
  const isFirstDesk = address === clinic.issuers[0];
  const exchangeClosed = chainTime >= clinic.cutoff;
  const teamFirst = clinic.accepted && !isDesk;
  const bookingProps = { booking: myBooking, wallet, clinic, realm, chainTime, refresh, hasFreshRead: !error };
  const teamActions = <aside className="clinic-team-actions">
    {!readOnly && <Booking {...bookingProps} />}
    {clinic.accepted && !readOnly && <ClinicExchanges key={`${realm}:${clinic.id}:${wallet.account?.chainId}:${address}`}
      clinic={clinic} booking={myBooking} roster={roster} chainTime={chainTime} wallet={wallet}
      refresh={refresh} canCompose={!exchangeClosed && !error} realm={realm} />}
    {myBooking && exchangeClosed && <p className="notice">The exchange window has closed. Your appointment is shown above.</p>}
    {clinic.accepted && <OpenProposal clinicId={clinic.id} realm={realm} />}
  </aside>;

  async function copyClinicLink() {
    try {
      await navigator.clipboard.writeText(new URL(clinicHref(id, realm), location.origin).href);
      setCopied("Clinic link copied.");
    } catch { setCopied("Copy this page’s address to share the clinic."); }
  }

  return <>
    <div className="page-head">
      <div>
        <p className="kicker">MENTOR CLINIC · ONYX</p>
        <h1>{proposal ? `Exchange #${proposal.id}` : clinicLabel(clinic.id, realm)}</h1>
        {proposal && <p className="muted">{clinicLabel(clinic.id, realm)}</p>}
        <p className="muted">Clinic starts {deadlineTime(clinic.start)} · Exchange cutoff {deadlineTime(clinic.cutoff)}</p>
      </div>
      {proposal ? <a className="button secondary" href={clinicHref(id, realm)}>
        {proposal.state === "stale" || proposal.state === "expired" ? "View current roster" : "Back to roster"}
      </a>
        : <div className="button-row clinic-page-actions">
          {clinic.accepted && (readOnly || hasRecoveryWorkspace(realm) || !exchangeClosed) && realm !== TRANSFER_REALM &&
            <a className="button primary" href={clinicHref(id, realm) + "/recovery"}>
              {readOnly ? "View recovery record" : exchangeClosed ? "Recovery workspace" : "Recover schedule"}</a>}
          {clinic.accepted && !exchangeClosed && !readOnly && realm !== REALM &&
            <a className={hasBookingCalendars(realm) ? "button secondary" : "button primary"}
              href={`${transferRoot(realm)}?clinic=${id}`}>Transfer between clinics</a>}
          <a className="button secondary" href={`https://onyx.testnets.gno.land/${realm.slice("gno.land/".length)}:${id}`}>View on Gno ↗</a>
        </div>}
    </div>
    {error && <div className="notice recovery-calendar-status">
      <p role="status">{error} Showing the last confirmed view.</p>
      <button type="button" className="button secondary" onClick={() => setRetry(value => value + 1)}>Retry Onyx read</button>
    </div>}
    {proposal ? <div className="clinic-grid">
      {receipt && <div>
        <ReceiptPanel receipt={receipt} footer={hasRecoveryWorkspace(realm) ? <>
          {receipt.time >= clinic.start && <p className="caption">Settled after the clinic opened. Every affected appointment was still ahead.</p>}
          <div className="button-row">
            <a className="button secondary" href={clinicHref(id, realm) + "?desk=a"}>Desk A roster</a>
            <a className="button secondary" href={clinicHref(id, realm) + "?desk=b"}>Desk B roster</a>
            <a className="button secondary" href={recoveryStatusHref(id, realm, [receipt.proposal], location.origin)}>Shared recovery status</a>
          </div>
          <a href={blockLink(receipt.height)}>Onyx block {receipt.height.toLocaleString()} ↗</a>
        </> : undefined} />
        <ReceiptApprovals realm={realm} proposal={proposal} receipt={receipt} />
      </div>}
      <ProposalPanel proposal={proposal} clinic={clinic} roster={roster} wallet={wallet} hasFreshRead={!error} readOnly={readOnly} realm={realm} />
      {!receipt && !readOnly && <Booking {...bookingProps} showConnect={proposal.state !== "open"} />}
    </div> : <div className={`clinic-grid${teamFirst ? " clinic-team-view" : ""}`}>
      {teamFirst && teamActions}
      <div className="clinic-roster-column">
        {!clinic.accepted && <section className="panel draft clinic-draft-step">
          <p className="kicker">DRAFT REVISION {clinic.revision}</p>
          <h2>{exchangeClosed ? "Clinic draft expired" : clinic.teams.length < 2 ? "Enroll at least two teams" :
            isDesk && !isFirstDesk ? "Review the clinic draft" : "Waiting for the second desk"}</h2>
          <p className="muted">{exchangeClosed ? "The exchange cutoff passed before the second desk accepted." :
            clinic.teams.length < 2 ? "Desk A enrolls the teams before Desk B can accept the draft." :
              isFirstDesk ? "Send Desk B this link so they can accept the team list and schedule." :
                "Desk B accepts this team list and schedule before either desk can issue appointments."}</p>
          {!!clinic.teams.length && <ul>{clinic.teams.map(team => <li key={team.address}>{team.alias} <code>{shortAddress(team.address)}</code></li>)}</ul>}
          {isFirstDesk && clinic.teams.length >= 2 && !exchangeClosed && <div className="button-row clinic-share">
            <button className="button secondary" type="button" onClick={copyClinicLink}>Copy clinic link</button>
            <span className="caption" role="status">{copied}</span>
          </div>}
        </section>}
        <section className="panel roster" aria-label="Confirmed clinic roster">
          <div className="panel-heading"><div><p className="kicker">CONFIRMED ROSTER</p><h2>{deskIndex === undefined ? "Appointments" : `Desk ${deskIndex ? "B" : "A"} appointments`}</h2></div>
            <span className="tag">{appointments.filter(item => item.active).length} active</span></div>
          {clinic.accepted && <nav aria-label="Roster views" className="roster-views">
            <a aria-current={deskIndex === undefined ? "page" : undefined} href={clinicHref(id, realm)}>Both desks</a>
            <a aria-current={deskIndex === 0 ? "page" : undefined} href={clinicHref(id, realm) + "?desk=a"}>Desk A</a>
            <a aria-current={deskIndex === 1 ? "page" : undefined} href={clinicHref(id, realm) + "?desk=b"}>Desk B</a>
          </nav>}
          {supportsConfirmation && clinic.accepted && <p className="caption">
            {confirmationsUnavailable ? "Team confirmation status is unavailable. The roster shows desk assignments." :
              "Teams confirm their assigned appointments to reserve those times across clinics."}
          </p>}
          {appointments.length ? <div className="roster-list">{appointments.map(item => {
            const holderConfirmed = error ? undefined : item.holderConfirmed;
            const confirmed = item.active && item.holder && (!supportsConfirmation || holderConfirmed === true);
            let label = "Canceled";
            if (item.active && !item.holder) label = item.start > chainTime ? "Available" : "Past slot";
            else if (item.active && !supportsConfirmation) label = "Confirmed";
            else if (item.active) label = holderConfirmed === undefined ? "Assigned" : holderConfirmed ? "Confirmed by team" : "Unconfirmed";
            return <div className="roster-row" key={item.id}>
              <div className="roster-time">{localTime(item.start)}<small>WAT</small></div>
              <div><strong>{item.alias || "Open appointment"}</strong><span>{deskLabel(clinic, item.issuer)} · Appointment #{item.id}</span></div>
              <span className={`tag ${confirmed ? "confirmed" : ""}`}>{label}</span>
            </div>;
          })}</div> : <p className="muted">{!clinic.accepted ? "Appointments appear after both desks have accepted the clinic." :
            supportsConfirmation ? deskIndex === undefined ? "No active appointments." : "This desk has no active appointments." :
              deskIndex === undefined ? "Neither desk has issued an appointment yet." : "This desk has no appointments yet."}</p>}
        </section>
        {hasBookingCalendars(realm) && clinic.accepted && <RosterHistory clinic={clinic} realm={realm} />}
        {isDesk && !readOnly && <DeskPanel clinic={clinic} roster={roster} wallet={wallet} realm={realm}
          chainTime={chainTime} hasFreshRead={!error} pendingMembers={pendingMembers} />}
      </div>
      {!teamFirst && teamActions}
    </div>}
  </>;
}

function Booking({ booking, wallet, clinic, realm, chainTime, refresh, hasFreshRead, showConnect = true }: {
  booking?: Reservation; wallet: Wallet; clinic: Clinic; realm: string; chainTime: number;
  refresh: number; hasFreshRead: boolean; showConnect?: boolean;
}) {
  const supportsConfirmation = hasBookingConfirmation(realm);
  return <section className="panel booking">
    <p className="kicker">YOUR APPOINTMENT</p>
    {booking ? <><h2>{localTime(booking.start)} <small>WAT</small></h2>
      <p>{booking.alias} · {deskLabel(clinic, booking.issuer)}</p>
      {supportsConfirmation ? <BookingConfirmation key={`${realm}:${clinic.id}:${booking.id}:${booking.revision}:${booking.holder}`}
        booking={booking} wallet={wallet} clinic={clinic.id} realm={realm} chainTime={chainTime} refresh={refresh}
        hasFreshRead={hasFreshRead} /> : <span className="tag confirmed">Confirmed</span>}</> :
      <><h2>{wallet.account ? "No booking for this wallet" : "See your booking"}</h2>
        <p className="muted">{wallet.account ? "Both desks see the same confirmed assignments." :
          supportsConfirmation ? "Connect the Adena account enrolled in this clinic to review and confirm your appointment." :
            "Connect the Adena account enrolled in this clinic to see your appointment and approve an exchange."}</p>
        {showConnect && !wallet.account && <button type="button" className="button secondary" onClick={wallet.connect} disabled={wallet.busy}>Connect Adena</button>}</>}
  </section>;
}

function BookingConfirmation({ booking, wallet, clinic, realm, chainTime, refresh, hasFreshRead }: {
  booking: Reservation; wallet: Wallet; clinic: number; realm: string; chainTime: number; refresh: number; hasFreshRead: boolean;
}) {
  const [observation, setObservation] = useState<{ token: string; status: "confirmed" | "assigned" | "unavailable" }>();
  const [attempt, setAttempt] = useState(0);
  const [sending, setSending] = useState(false);
  const [signed, setSigned] = useState(false);
  const token = `${chainTime}:${refresh}:${attempt}`;
  const confirmed = signed || observation?.status === "confirmed";
  const current = observation?.token === token;
  const canConfirm = current && observation.status === "assigned" && !confirmed && chainTime < booking.start &&
    hasFreshRead && wallet.ready && wallet.account?.chainId === NETWORK && wallet.account.address === booking.holder;

  useEffect(() => {
    if (confirmed || !hasFreshRead) return;
    let active = true;
    void readBookingConfirmed(clinic, booking, realm).then(result => {
      if (active) setObservation({ token, status: result ? "confirmed" : "assigned" });
    }, () => { if (active) setObservation({ token, status: "unavailable" }); });
    return () => { active = false; };
  }, [booking, clinic, confirmed, hasFreshRead, realm, token]);

  async function confirm() {
    if (!canConfirm || sending) return;
    setSending(true);
    try {
      const result = await wallet.send("ConfirmBooking", [clinic, booking.id, booking.revision], "Appointment confirmation", clinic, realm);
      if (result) setSigned(true);
    } finally { setSending(false); }
  }

  let message = "Confirm this time to reserve it in your SlotSwitch calendar across clinics.";
  if (confirmed) message = "This time is reserved in your SlotSwitch calendar across clinics.";
  else if (!hasFreshRead) message = "Confirmation pauses until the latest Onyx roster loads.";
  else if (!current) message = "Checking whether your team has confirmed this appointment.";
  else if (observation.status === "unavailable") message = "Onyx could not check your team’s confirmation.";
  else if (chainTime >= booking.start) message = "Team confirmation closed when this appointment started.";

  return <>
    <span className={`tag${confirmed ? " confirmed" : ""}`}>{confirmed ? "Confirmed by team" : "Desk assigned"}</span>
    <p className="muted" role="status">{message}</p>
    {current && observation.status === "unavailable" && hasFreshRead && !confirmed &&
      <button type="button" className="button secondary" onClick={() => setAttempt(previous => previous + 1)}>Retry confirmation check</button>}
    {current && observation.status === "assigned" && !confirmed && chainTime < booking.start && <>
      {wallet.account?.chainId !== NETWORK ? <button type="button" className="button secondary" onClick={wallet.connect}>
        Reconnect Adena on Onyx</button> : <button type="button" className="button primary" onClick={confirm} disabled={!canConfirm || sending}>
          {sending ? "Confirming appointment…" : "Confirm appointment"}</button>}
    </>}
  </>;
}

type SavedProposal = { id: number; state: "checking" | "open" | "unavailable" | "terminal" };

function ClinicExchanges({ clinic, booking, roster, chainTime, wallet, refresh, canCompose, realm }: {
  clinic: Clinic; booking?: Reservation; roster: Reservation[]; chainTime: number;
  wallet: Wallet; refresh: number; canCompose: boolean; realm: string;
}) {
  const account = wallet.account?.chainId === NETWORK ? wallet.account.address : undefined;
  const clinicId = clinic.id;
  const [saved, setSaved] = useState<SavedProposal | undefined>(() => {
    const id = account ? lastProposal(account, clinicId, realm) : undefined;
    return id === undefined ? undefined : { id, state: "checking" };
  });
  const creation = wallet.creation?.kind === "proposal" && wallet.creation.clinic === clinicId ? wallet.creation : undefined;

  useEffect(() => {
    if (!account) return;
    const owner = account;
    let active = true;
    let request = 0;
    const prefix = proposalStoragePrefix(owner, clinicId, realm);

    async function readSaved() {
      const sequence = ++request;
      const id = lastProposal(owner, clinicId, realm);
      if (id === undefined) { setSaved(undefined); return; }
      setSaved(previous => previous?.id === id ? previous : { id, state: "checking" });
      try {
        const proposal = await readProposal(clinicId, id, realm);
        if (!active || sequence !== request) return;
        if (proposal.clinic !== clinicId || proposal.id !== id) throw new Error("Unexpected proposal.");
        if ((proposal.state === "open" || proposal.state === "blocked") && proposal.moves[0]?.holder === owner) {
          setSaved({ id, state: "open" });
        } else if (["settled", "stale", "expired", "closed"].includes(proposal.state) ||
          (proposal.state === "open" && proposal.moves[0])) {
          setSaved({ id, state: "terminal" });
        } else {
          setSaved({ id, state: "unavailable" });
        }
      } catch {
        if (active && sequence === request) setSaved({ id, state: "unavailable" });
      }
    }

    function onStorage(event: StorageEvent) {
      if (event.key === null || event.key.startsWith(prefix)) void readSaved();
    }
    void readSaved();
    const poll = window.setInterval(readSaved, 15000);
    window.addEventListener("storage", onStorage);
    return () => {
      active = false;
      window.clearInterval(poll);
      window.removeEventListener("storage", onStorage);
    };
  }, [account, clinicId, refresh, realm]);

  return <>
    {saved && saved.state !== "terminal" && !creation && <section className="panel compact">
      <h2>Your exchange proposal</h2>
      {saved.state === "checking" ? <p className="muted" role="status">Checking proposal #{saved.id} on Onyx.</p> : <>
        <p className="muted">{saved.state === "open" ? "Review approvals, share the link, or withdraw this proposal." :
          "Onyx could not load the status of your saved proposal."}</p>
        <a className="button secondary" href={proposalHref(clinicId, saved.id, realm)}>{saved.state === "open" ?
          `Open your proposal #${saved.id}` : `Check saved proposal #${saved.id}`}</a>
      </>}
    </section>}
    {booking && booking.start > chainTime + 1 && canCompose && !creation && saved?.state !== "open" && saved?.state !== "checking" &&
      <Composer key={`${booking.holder}:${booking.id}:${booking.revision}`}
        clinic={clinic} booking={booking} roster={roster} chainTime={chainTime} wallet={wallet} realm={realm} />}
  </>;
}

function OpenProposal({ clinicId, realm }: { clinicId: number; realm: string }) {
  return <details className="panel compact proposal-lookup">
    <summary>Open a proposal by number</summary>
    <form className="form" action={clinicHref(clinicId, realm)} onSubmit={event => {
      event.preventDefault();
      const id = Number(new FormData(event.currentTarget).get("proposal"));
      if (Number.isSafeInteger(id) && id > 0) window.location.assign(proposalHref(clinicId, id, realm));
    }}>
      <label>Open proposal number<input name="proposal" type="number" min="1" required placeholder="e.g. 3" /></label>
      <button className="button secondary">Open proposal</button>
    </form>
  </details>;
}

function RosterHistory({ clinic, realm }: { clinic: Clinic; realm: string }) {
  const [page, setPage] = useState<Reservation[]>([]);
  const [after, setAfter] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ended, setEnded] = useState(false);
  const pageSize = 20;
  async function load(restart = false) {
    setBusy(true);
    setError("");
    try {
      const cursor = restart ? 0 : after;
      const entries = await evaluate(`RosterPage(${clinic.id},${cursor},${pageSize})`, realm);
      if (!Array.isArray(entries)) throw new Error("Onyx returned invalid appointment history.");
      const slots = entries.map(parseReservation);
      setPage(previous => restart ? slots : [...previous, ...slots]);
      setAfter(slots.at(-1)?.id ?? cursor);
      setEnded(slots.length < pageSize);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Appointment history is unavailable.");
    } finally { setBusy(false); }
  }
  const canceled = page.filter(item => !item.active);
  return <details className="panel compact proposal-lookup">
    <summary>Appointment history</summary>
    <p className="muted">Canceled appointments keep their original numbers.</p>
    {!!canceled.length && <ul>{canceled.map(item => <li key={item.id}>
      #{item.id} · {localTime(item.start)} WAT · {deskLabel(clinic, item.issuer)} · {item.alias || "Open appointment"}
    </li>)}</ul>}
    {ended && !canceled.length && <p className="muted">There are no canceled appointments.</p>}
    {error && <p className="form-message" role="status">{error}</p>}
    <div className="button-row">
      {!ended && <button type="button" className="button secondary" onClick={() => void load()} disabled={busy}>
        {busy ? "Loading history…" : after ? "Load more history" : "Load history"}
      </button>}
      {(after > 0 || ended) && <button type="button" className="button secondary" onClick={() => void load(true)} disabled={busy}>
        Refresh history
      </button>}
    </div>
  </details>;
}

function DeskPanel({ clinic, roster, wallet, realm, chainTime, hasFreshRead, pendingMembers }: {
  clinic: Clinic; roster: Reservation[]; wallet: Wallet; realm: string; chainTime: number;
  hasFreshRead: boolean; pendingMembers: PendingMember[];
}) {
  const address = wallet.account?.address;
  const isFirst = address === clinic.issuers[0];
  const current = hasBookingCalendars(realm);
  const ended = chainTime >= clinic.end;
  const canSign = wallet.ready && hasFreshRead;
  const [cancel, setCancel] = useState<Reservation>();
  const mySlots = roster.filter(item => item.issuer === address && item.active && item.start > chainTime);
  const selected = cancel && mySlots.find(item => item.id === cancel.id && item.revision === cancel.revision && item.holder === cancel.holder);
  const availableTeams = clinic.teams.filter(team => !roster.some(item => item.active && item.holder === team.address));

  async function enroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSign) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const result = await wallet.send(clinic.accepted ? "ProposeMember" : "Enroll",
      [clinic.id, String(data.get("address")).trim(), String(data.get("alias")).trim()],
      clinic.accepted ? "Enrollment request" : "Team enrollment", clinic.id);
    if (result) form.reset();
  }
  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSign) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const team = String(data.get("team"));
    const time = zoned(data.get("time"));
    const result = team === "vacant" && current ?
      await wallet.send("OfferSlot", [clinic.id, time], "Open appointment", clinic.id) :
      await wallet.send("Issue", [clinic.id, time, team], "Appointment", clinic.id);
    if (result) form.reset();
  }
  async function assign(event: FormEvent<HTMLFormElement>, slot: Reservation) {
    event.preventDefault();
    if (!canSign) return;
    const form = event.currentTarget;
    const team = String(new FormData(form).get("team"));
    if (await wallet.send("AssignSlot", [clinic.id, slot.id, slot.revision, team], "Appointment assignment", clinic.id)) form.reset();
  }
  return <section className="panel desk">
    <p className="kicker">{isFirst ? "DESK A" : "DESK B"}</p><h2>Desk controls</h2>
    {hasRecoveryWorkspace(realm) && ((!clinic.accepted && isFirst && chainTime < clinic.cutoff) || (clinic.accepted && !ended)) &&
      <BulkSetup key={`${realm}:${clinic.id}`} clinic={clinic} roster={roster} chainTime={chainTime}
        realm={realm} wallet={wallet} hasFreshRead={hasFreshRead} />}
    {((!clinic.accepted && isFirst && chainTime < clinic.cutoff) || (current && clinic.accepted && !ended)) &&
      <form className="form" onSubmit={enroll}>
      {clinic.accepted && <p className="muted">The other desk approves each new enrollment.</p>}
      <div className="form-row">
        <label>Public team alias<input name="alias" maxLength={24} required pattern={String.raw`[A-Za-z0-9 \-]+`} /></label>
        <label>Onyx address<input name="address" required pattern="g1[02-9ac-hj-np-z]{38}" /></label>
      </div><button className="button secondary" disabled={!canSign}>{clinic.accepted ? "Request enrollment" : "Enroll team"}</button>
    </form>}
    {!!pendingMembers.length && <div className="manage-list" aria-label="Pending enrollment requests">
      {pendingMembers.map(member => <div key={member.id}>
        <span><strong>{member.alias}</strong> · <code className="member-address">{member.address}</code> · Requested by {deskLabel(clinic, member.proposer)}</span>
        {member.proposer === address ?
          <button type="button" className="button secondary" disabled={!canSign}
            onClick={() => wallet.send("WithdrawMember", [clinic.id, member.id], "Enrollment withdrawal", clinic.id)}>Withdraw request</button> :
          <button type="button" className="button secondary" disabled={!canSign || ended}
            onClick={() => wallet.send("ApproveMember", [clinic.id, member.id], "Enrollment approval", clinic.id)}>Approve enrollment</button>}
      </div>)}
    </div>}
    {!clinic.accepted && !isFirst && <button type="button" className="button primary"
      disabled={!canSign || clinic.teams.length < 2 || chainTime >= clinic.cutoff}
      onClick={() => wallet.send("Accept", [clinic.id, clinic.revision], "Draft acceptance", clinic.id)}>
      Accept draft revision {clinic.revision}
    </button>}
    {clinic.accepted && !ended && <form className="form" onSubmit={issue}>
      <div className="form-row">
        <label>Team<select required name="team" defaultValue="">
          <option value="">Select a team</option>
          {current && <option value="vacant">Leave this appointment open</option>}
          {availableTeams.map(team => <option key={team.address} value={team.address}>{team.alias}</option>)}
        </select></label>
        <label>Appointment time (WAT)<input required name="time" type="datetime-local" /></label>
      </div><button className="button secondary" disabled={!canSign || (!current && !availableTeams.length)}>Issue appointment</button>
    </form>}
    {cancel && !selected && <p className="notice" role="status">This appointment changed. Review the current roster before canceling.</p>}
    {!!mySlots.length && <div className="manage-list">{mySlots.map(item => <div key={item.id}>
      <span>{localTime(item.start)} · {item.alias || "Open appointment"}</span>
      {current && !item.holder && !!availableTeams.length && <form className="form" key={item.revision} onSubmit={event => assign(event, item)}>
        <label>Assign appointment #{item.id}<select name="team" required defaultValue="">
          <option value="">Select a team</option>
          {availableTeams.map(team => <option key={team.address} value={team.address}>{team.alias}</option>)}
        </select></label>
        <button className="button secondary" disabled={!canSign}>Assign appointment</button>
      </form>}
      {selected?.id === item.id ? <div className="button-row">
        <button type="button" className="button danger" disabled={!canSign} onClick={async () => {
          const args = current ? [clinic.id, item.id, item.revision] : [clinic.id, item.id];
          if (await wallet.send("CancelSlot", args, "Appointment cancellation", clinic.id)) setCancel(undefined);
        }}>Confirm cancellation</button>
        <button type="button" className="button secondary" onClick={() => setCancel(undefined)}>Keep slot</button>
      </div> : <button className="link" type="button" disabled={!hasFreshRead} onClick={() => setCancel(item)}>Cancel appointment</button>}
    </div>)}</div>}
  </section>;
}

function Composer({ clinic, booking, roster, chainTime, wallet, realm }: {
  clinic: Clinic; booking: Reservation; roster: Reservation[]; chainTime: number; wallet: Wallet; realm: string;
}) {
  const current = hasRecoveryWorkspace(realm);
  const [size, setSize] = useState(2);
  const [choices, setChoices] = useState<(Reservation | undefined)[]>([]);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const candidates = roster.filter(item => item.active && item.holder && item.id !== booking.id && item.start > chainTime + 1);
  const matches = (slot: Reservation, expected: Reservation) => slot.id === expected.id &&
    slot.revision === expected.revision && slot.holder === expected.holder && slot.active;
  const selected = Array.from({ length: size - 1 }, (_, index) => {
    const choice = choices[index];
    return choice && candidates.find(slot => matches(slot, choice));
  });
  const slots = selected.every(slot => slot !== undefined) ? [booking, ...selected] : [];
  const deadline = (now: number) => Math.min(clinic.cutoff, now + 86400, ...slots.map(slot => slot.start - 1));
  const expiry = slots.length ? deadline(chainTime) : 0;
  const appointment = (slot: Reservation) => `${deskLabel(clinic, slot.issuer)} · ${localTime(slot.start)} WAT`;

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!wallet.ready || !slots.length || expiry <= chainTime || checking) return;
    setError("");
    setChecking(true);
    try {
      if (current) {
        const fresh = await readRecoverySchedule(clinic.id, realm);
        if (fresh.chainTime >= expiry || slots.some(expected => !fresh.roster.some(slot => matches(slot, expected)))) {
          setError("The roster or exchange window changed. Review the appointments again.");
          return;
        }
        const blocked = slots.some((slot, index) => fresh.conflicts.some(conflict =>
          conflict.fromId === slot.id && conflict.toId === slots[(index + 1) % slots.length].id));
        if (blocked) {
          setError("A team already has another booking at one of these times. Choose a different exchange.");
          return;
        }
      }
      const width = current ? 4 : 3;
      const ids = Array.from({ length: width }, (_, index) => slots[index]?.id ?? 0);
      const revisions = Array.from({ length: width }, (_, index) => slots[index]?.revision ?? 0);
      await wallet.send(current ? "ProposeCycle" : "Propose", [clinic.id, ...ids, ...revisions, expiry], "Exchange proposal", clinic.id);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Onyx could not check the appointments.");
    } finally {
      setChecking(false);
    }
  }
  return <section className="panel compact">
    <h2>Propose an exchange</h2>
    <form className="form" onSubmit={create}>
      <fieldset className="choice" disabled={checking}><legend>Teams in this exchange</legend>
        {(current ? [2, 3, 4] : [2, 3]).map(count => <label key={count}>
          <input type="radio" name="size" checked={size === count} onChange={() => {
            setSize(count);
            setChoices(previous => previous.slice(0, count - 1));
            setError("");
          }} /> {count} teams
        </label>)}
      </fieldset>
      {selected.map((choice, index) => <label key={index}>{["Your requested time", "Third team’s appointment", "Fourth team’s appointment"][index]}
        <select required disabled={checking} value={choice?.id ?? ""} aria-invalid={Boolean(choices[index] && !choice) || undefined}
          aria-describedby={choices[index] && !choice ? "changed-appointment" : undefined} onChange={event => {
            const id = Number(event.currentTarget.value);
            setChoices(selected.map((value, offset) => offset === index ? candidates.find(slot => slot.id === id) : value));
            setError("");
          }}>
          <option value="">Select an appointment</option>
          {candidates.filter(slot => selected.every((other, offset) => offset === index || other?.id !== slot.id)).map(slot =>
            <option key={slot.id} value={slot.id}>{appointment(slot)} · {slot.alias}</option>)}
        </select></label>)}
      {selected.some((slot, index) => choices[index] && !slot) && <p className="form-message" id="changed-appointment" role="status">
        An appointment in your draft changed. Select the affected appointment again to review the new exchange.
      </p>}
      {!!slots.length && <div className="preview-list">{slots.map((slot, index) => <p key={slot.id}>
        <strong>{slot.alias}</strong> <span>{appointment(slot)} → {appointment(slots[(index + 1) % slots.length])}</span>
      </p>)}</div>}
      {expiry > 0 && <p className="caption">Approval cutoff {deadlineTime(expiry)}</p>}
      {error && <p className="form-message" role="status">{error}</p>}
      <button className="button primary" disabled={!wallet.ready || !slots.length || expiry <= chainTime || checking}>
        {checking ? "Checking exchange…" : current ? "Propose and approve my move" : "Create proposal"}
      </button>
    </form>
  </section>;
}

const proposalLabels: Record<string, string> = {
  open: "Open", blocked: "Schedule conflict", settled: "Settled", expired: "Expired", stale: "Booking changed", closed: "Closed",
};
const teamNames = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

function ProposalPanel({ proposal, clinic, roster, wallet, hasFreshRead, readOnly, realm }: {
  proposal: Proposal; clinic: Clinic; roster: Reservation[]; wallet: Wallet; hasFreshRead: boolean; readOnly: boolean; realm: string;
}) {
  const mine = proposal.moves.find(move => move.holder === wallet.account?.address);
  const owner = proposal.moves[0]?.holder === wallet.account?.address;
  const open = proposal.state === "open" && proposal.moves.length > 0;
  const blocked = proposal.state === "blocked";
  const waiting = proposal.moves.filter(move => !move.approved);
  const allApproved = open && waiting.length === 0;
  const finalApproval = hasRecoveryWorkspace(realm) && open && mine && !mine.approved && waiting.length === 1;
  const canSign = hasFreshRead && wallet.ready;
  let nextAction = "Connect your team’s Adena wallet to take part.";
  if (wallet.account) {
    if (wallet.account.chainId !== NETWORK) nextAction = "Switch Adena to Onyx and reconnect to sign.";
    else if (!mine) nextAction = "Only the teams listed in this exchange can sign.";
    else if (allApproved) nextAction = "Settle the exchange to update the shared roster.";
    else if (finalApproval) nextAction = "Your approval is the last one. You can approve and settle in one transaction.";
    else if (mine.approved) nextAction = "You’ve approved. Share the proposal with the teams that still need to approve.";
    else nextAction = "Check the appointment you give and receive, then approve.";
  }
  const updatedSlots = proposal.state === "stale" && hasFreshRead ? roster.filter(slot =>
    proposal.moves.some(({ gives }) => gives.id === slot.id &&
      (gives.holder !== slot.holder || gives.active !== slot.active || gives.revision !== slot.revision))) : [];
  const [copied, setCopied] = useState("");
  const shareApproval = hasRecoveryWorkspace(realm) && open;
  async function share() {
    try {
      const url = shareApproval ? new URL(proposalHref(clinic.id, proposal.id, realm), location.origin).href : location.href;
      await navigator.clipboard.writeText(url);
      setCopied(shareApproval ? "Approval link copied." : "Proposal link copied.");
    } catch { setCopied("Copy this page’s address to share it."); }
  }
  return <section className="panel">
    <div className="panel-heading">
      <div><p className="kicker">EXACT EXCHANGE</p><h2>What each team gets</h2></div>
      <span className={`tag ${proposal.state === "settled" ? "confirmed" : ""}`}>{proposalLabels[proposal.state] ?? "Unavailable"}</span>
    </div>
    {hasRecoveryWorkspace(realm) && mine && (open || blocked || proposal.state === "settled") ?
      <RecoveryTeamSummary clinic={clinic} current={mine.gives} proposed={mine.receives}
        cutoff={proposal.state === "settled" ? undefined : proposal.expiry} settled={proposal.state === "settled"} /> :
      proposal.expiry > 0 && <p className="muted">Approval cutoff {deadlineTime(proposal.expiry)}</p>}
    {open && !readOnly && <div className="notice proposal-status" role="status">
      {hasFreshRead ? <>
        <strong>{allApproved ? "Ready to settle" : `${proposal.moves.length - waiting.length} of ${proposal.moves.length} teams approved`}</strong>
        {allApproved ? <p>Every team approved. Any participating team can settle.</p>
          : <p>Waiting for {teamNames.format(waiting.map(move => move.gives.alias))}. Current bookings stay in place.</p>}
        <p>{nextAction}</p>
      </> : <strong>Signing pauses until the latest Onyx state loads.</strong>}
    </div>}
    {open && !readOnly && hasFreshRead && wallet.account?.chainId !== NETWORK && <div className="proposal-connect">
      <button className="button secondary" type="button" onClick={wallet.connect} disabled={wallet.busy}>
        {wallet.account ? "Reconnect Adena on Onyx" : "Connect Adena to review"}
      </button>
    </div>}
    {blocked && <p className="notice" role="status">A team has another booking at one of the proposed times. The current bookings stay in place.</p>}
    {proposal.state === "stale" && <div className="notice proposal-status" role="status">
      <strong>An appointment changed</strong>
      <p>This exchange is closed. Review the current roster before creating a fresh proposal.</p>
      {!!updatedSlots.length && <ul>{updatedSlots.map(slot => <li key={slot.id}>
        {deskLabel(clinic, slot.issuer)} · {localTime(slot.start)} WAT · {slot.active ? `Booked by ${slot.alias}` : "Canceled"}
      </li>)}</ul>}
    </div>}
    {proposal.state === "expired" && <p className="notice" role="status">
      The approval window ended. Review the current roster for the latest appointments.
    </p>}
    {proposal.moves.length ? <div className="moves">
      {proposal.moves.map(move => <div className={`move ${mine?.holder === move.holder ? "own" : ""}`} key={move.holder}>
        <div><strong>{move.gives.alias}</strong><small>{mine?.holder === move.holder ? "Your booking" : shortAddress(move.holder)}</small></div>
        <div className="proposal-move-times">
          <div><small className="proposal-move-label">{open || blocked ? "Current" : "Original"} · {deskLabel(clinic, move.gives.issuer)}</small>
            <b>{localTime(move.gives.start)} WAT</b></div>
          <span aria-hidden="true">→</span>
          <div><small className="proposal-move-label">{proposal.state === "settled" ? "Confirmed" : "Proposed"} · {deskLabel(clinic, move.receives.issuer)}</small>
            <b>{localTime(move.receives.start)} WAT</b></div>
        </div>
        <span className={`tag ${move.approved ? "confirmed" : ""}`}>{move.approved ? "Approved" : "Waiting"}</span>
      </div>)}</div> : <p className="muted">This proposal is closed or unavailable. The clinic roster shows the current assignments.</p>}
    {!!proposal.moves.length && <div className="button-row">
      {!readOnly && allApproved && mine && <button type="button" className="button primary" disabled={!canSign}
        onClick={() => wallet.send("Settle", [clinic.id, proposal.id], "Exchange settlement", clinic.id)}>Settle exchange</button>}
      {!readOnly && finalApproval && <button type="button" className="button primary" disabled={!canSign}
        onClick={() => wallet.send("ApproveAndSettle", [clinic.id, proposal.id], "Final approval and settlement", clinic.id)}>Approve and settle</button>}
      {!readOnly && mine && (open || (blocked && mine.approved)) &&
        <button type="button" className={mine.approved || finalApproval ? "button secondary" : "button primary"} disabled={!canSign}
        onClick={() => wallet.send("Approve", [clinic.id, proposal.id, !mine.approved], mine.approved ? "Approval withdrawal" : "Exchange approval", clinic.id)}>
        {mine.approved ? "Withdraw approval" : finalApproval ? "Approve only" : "Approve this exchange"}
      </button>}
      {!readOnly && (open || blocked) && owner && <button type="button" className="button secondary" disabled={!canSign}
        onClick={() => wallet.send("Withdraw", [clinic.id, proposal.id], "Proposal withdrawal", clinic.id)}>Withdraw proposal</button>}
      <button className="button secondary" type="button" onClick={share}>{shareApproval ? "Copy approval link" : "Copy link"}</button>
      {hasRecoveryWorkspace(realm) && !readOnly && <a className="button secondary"
        href={recoveryHandoffHref(clinic.id, realm, proposal.id, location.origin)}>Track in recovery workspace</a>}
      <span className="caption" role="status">{copied}</span>
    </div>}
  </section>;
}

export function ReceiptPanel({ receipt, footer }: { receipt: Receipt; footer?: ReactNode }) {
  return <section className="panel receipt">
    <p className="kicker">CONFIRMED RECEIPT</p><h2>Bookings updated</h2>
    <p className="muted">{deadlineTime(receipt.time)}</p>
    <div className="receipt-rows">{receipt.before.map((before, index) => <div key={before.id}>
      <strong>{localTime(before.start)} WAT</strong>
      <span>{before.alias} → <b>{receipt.after[index].alias}</b></span>
    </div>)}</div>
    {footer || <a href={blockLink(receipt.height)}>Onyx block {receipt.height.toLocaleString()} ↗</a>}
  </section>;
}
