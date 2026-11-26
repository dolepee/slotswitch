import { useState } from "react";
import { createRoot } from "react-dom/client";
import { GNOWEB, blockLink, shortAddress } from "./chain.ts";
import { ClinicPage, NewClinic, clinicHref, proposalHref } from "./ClinicApp.tsx";
import { Replay } from "./Replay.tsx";
import { useWallet } from "./wallet.ts";
import "./style.css";

const safeId = (value: string | undefined) =>
  value && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : undefined;

function Mark() {
  return <span className="mark" aria-hidden="true"><span>↔</span></span>;
}

function Home() {
  return <>
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-copy">
        <p className="kicker">FOR MENTOR CLINICS</p>
        <h1 id="hero-title">A shared roster.<br /><em>Room to swap.</em></h1>
        <p className="hero-lead">Move mentor appointments across two desks. Every team approves its new time, and both desks see the same confirmed roster.</p>
        <div className="button-row">
          <a className="button primary" href="/demo">See a three-way swap <span aria-hidden="true">→</span></a>
          <a className="button secondary" href="#clinic-access">Open a clinic</a>
        </div>
      </div>
      <div className="hero-board">
        <div className="board-head"><span className="kicker">MENTOR APPOINTMENTS</span><span className="board-mark" aria-hidden="true">↔</span></div>
        <h2>When three teams need to move</h2>
        <div className="board-columns"><span>TEAM</span><span>CURRENT</span><span aria-hidden="true"></span><span>REQUESTED</span></div>
        {[
          ["A", "10:00", "10:15"],
          ["B", "10:15", "10:30"],
          ["C", "10:30", "10:00"],
        ].map(([team, from, to]) => <div className="board-line" key={team}>
          <span className="board-team"><i aria-hidden="true">{team}</i> Team {team}</span>
          <span>{from}</span><span aria-label="to">→</span><strong>{to}</strong>
        </div>)}
        <p className="board-note"><span aria-hidden="true">✓</span> Each team approves before any booking moves.</p>
      </div>
    </section>
    <section className="access panel" id="clinic-access">
      <div><p className="kicker">CLINIC ACCESS</p><h2>Find your appointment</h2>
        <p className="muted">Use the clinic number your desk shared with you.</p></div>
      <form className="access-form" onSubmit={event => {
        event.preventDefault();
        const id = safeId(String(new FormData(event.currentTarget).get("clinic")));
        if (id) window.location.assign(clinicHref(id));
      }}>
        <label>Clinic number<input type="number" min="1" name="clinic" required placeholder="e.g. 2" /></label>
        <button className="button primary">Open clinic</button>
      </form>
      <a className="text-action" href="/new">Create a clinic →</a>
    </section>
  </>;
}

function App() {
  const [refresh, setRefresh] = useState(0);
  const wallet = useWallet(() => setRefresh(previous => previous + 1));
  const route = location.pathname.split("/").filter(Boolean);
  const clinic = safeId(route[1]);
  const proposal = safeId(route[3]);
  const isClinic = route[0] === "clinic" && clinic && (route.length === 2 || (route.length === 4 && route[2] === "proposal" && proposal));
  const replay = route.length === 1 && route[0] === "demo";
  const create = route.length === 1 && route[0] === "new";
  const created = wallet.creation;
  const creationLink = created?.kind === "clinic" && create ? clinicHref(created.id) :
    created?.kind === "proposal" && isClinic && route.length === 2 && created.clinic === clinic ?
      proposalHref(created.clinic, created.id) : undefined;
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header className="site-header">
      <div className="frame bar">
        <a className="wordmark" href="/" aria-label="SlotSwitch home"><Mark /> SlotSwitch</a>
        <nav aria-label="Main navigation">
          <a href="/#clinic-access" aria-current={isClinic || create ? "page" : undefined}>Clinic</a>
          <a href="/demo" aria-current={replay ? "page" : undefined}>Replay</a>
        </nav>
        <div className="wallet-area">
          <span className="network" title="Gno test network"><span aria-hidden="true"></span> Onyx testnet</span>
          <button className="button secondary wallet-button" type="button" onClick={wallet.connect} disabled={wallet.busy}>
            {wallet.account ? shortAddress(wallet.account.address) : "Connect Adena"}
          </button>
        </div>
      </div>
    </header>
    <main className="frame main" id="main">
      {(wallet.message || wallet.pending || creationLink) && <div className={"notice wallet-status" + (wallet.message?.error ? " error" : "")} role="status">
        <span>{wallet.message?.text || (creationLink ? "Confirmed on Onyx." : "There is a pending transaction in this tab.")}{" "}
          {wallet.message?.installAdena && <a href="https://docs.adena.app/user-guide/download" target="_blank" rel="noreferrer">Install Adena</a>}
          {wallet.message?.ref && <a href={blockLink(wallet.message.ref.height)} target="_blank" rel="noreferrer">Inspect block ↗</a>}</span>
        {creationLink && created && <a className="button primary" href={creationLink} onClick={wallet.clearCreation}>
          {created.kind === "clinic" ? `Open clinic #${created.id}` : `Review and share proposal #${created.id}`}
        </a>}
        {wallet.pending && <button className="button secondary" type="button" disabled={wallet.busy} onClick={wallet.refreshPending}>Check confirmation</button>}
      </div>}
      {!route.length ? <Home /> : replay ? <Replay /> : create ? <NewClinic wallet={wallet} /> : isClinic && clinic ?
        <ClinicPage id={clinic} proposalId={proposal} refresh={refresh} wallet={wallet} /> :
        <section className="panel narrow"><h1>Page unavailable</h1><a href="/">Return to SlotSwitch →</a></section>}
    </main>
    <footer className="frame site-footer">
      <a className="wordmark" href="/"><Mark /> SlotSwitch</a>
      <span>Appointment exchanges on Gno</span>
      <a href={GNOWEB}>View realm on Onyx ↗</a>
    </footer>
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
