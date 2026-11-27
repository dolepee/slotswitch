import { useState } from "react";
import { createRoot } from "react-dom/client";
import { GNOWEB, NETWORK, REALM, TRANSFER_REALM, blockLink, shortAddress } from "./chain.ts";
import { ClinicPage, NewClinic, clinicHref, proposalHref } from "./ClinicApp.tsx";
import { ExchangeMap } from "./ExchangeMap.tsx";
import { Replay } from "./Replay.tsx";
import { Recovery } from "./Recovery.tsx";
import { Transfers } from "./Transfers.tsx";
import { useWallet } from "./wallet.ts";
import "./style.css";

const safeId = (value: string | undefined) =>
  value && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : undefined;
const transfersEnabled = import.meta.env.VITE_TRANSFERS_ENABLED !== "false";

function Mark() {
  return <span className="mark" aria-hidden="true"><i /><i /></span>;
}

function Home() {
  const [clinicError, setClinicError] = useState("");
  return <div className="hero">
    <div className="hero-intro">
      <h1>Swap slots. <span>Stay in sync.</span></h1>
      <p className="hero-lead">Trade mentor appointments across two desks. Each team approves its new time, and both desks see the same confirmed roster.</p>
    </div>
    <section className="access" id="clinic-access" aria-labelledby="access-title">
      <h2 id="access-title">Find your appointment</h2>
      <p className="muted" id="clinic-help">Enter the clinic number your desk shared.</p>
      <form className="access-form" onSubmit={event => {
        event.preventDefault();
        const id = safeId(String(new FormData(event.currentTarget).get("clinic")));
        if (id) window.location.assign(clinicHref(id));
        else setClinicError("Enter a valid clinic number.");
      }}>
        <label>Clinic number<input type="number" min="1" name="clinic" required placeholder="e.g. 2"
          aria-invalid={Boolean(clinicError) || undefined}
          aria-describedby={clinicError ? "clinic-help clinic-error" : "clinic-help"}
          onChange={() => setClinicError("")} /></label>
        <button className="button primary">Open clinic <span aria-hidden="true">→</span></button>
        {clinicError && <p className="form-message" role="status" id="clinic-error">{clinicError}</p>}
      </form>
      <div className="access-desk"><span>Running a mentor desk?</span><a className="text-action" href="/new">Create a clinic <span aria-hidden="true">→</span></a></div>
    </section>
    <ExchangeMap />
  </div>;
}

function App() {
  const [refresh, setRefresh] = useState(0);
  const path = location.pathname.split("/").filter(Boolean);
  const versionedClinic = transfersEnabled && path[0] === "v2" && ["clinic", "new"].includes(path[1]);
  const isTransfer = transfersEnabled && path[0] === "transfers" && (path.length === 1 || (path.length === 2 && safeId(path[1])));
  const realm = versionedClinic || isTransfer ? TRANSFER_REALM : REALM;
  const wallet = useWallet(() => setRefresh(previous => previous + 1), realm);
  const route = versionedClinic ? path.slice(1) : path;
  const clinic = safeId(route[1]);
  const proposal = safeId(route[3]);
  const isClinic = route[0] === "clinic" && clinic && (route.length === 2 || (route.length === 4 && route[2] === "proposal" && proposal));
  const recovery = !versionedClinic && route.length === 3 && route[0] === "clinic" && clinic && route[2] === "recovery";
  const replay = route.length === 1 && route[0] === "demo";
  const create = route.length === 1 && route[0] === "new";
  const created = wallet.creation;
  const creationLink = created?.kind === "clinic" && create ? clinicHref(created.id, realm) :
    created?.kind === "proposal" && isClinic && route.length === 2 && created.clinic === clinic ?
      proposalHref(created.clinic, created.id, realm) :
      created?.kind === "transfer" && isTransfer && path.length === 1 ? `/transfers/${created.id}` : undefined;
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header className="site-header">
      <div className="frame bar">
        <a className="wordmark" href="/" aria-label="SlotSwitch home"><Mark /> SlotSwitch</a>
        <nav aria-label="Main navigation">
          <a href="/#clinic-access" aria-current={isClinic ? "page" : undefined}>Find a clinic</a>
          <a href="/new" aria-current={create && !versionedClinic ? "page" : undefined}>Create clinic</a>
          {transfersEnabled && <a href="/transfers" aria-current={isTransfer || versionedClinic ? "page" : undefined}>Transfers</a>}
        </nav>
        <div className="wallet-area">
          <span className={`network${wallet.account && wallet.account.chainId !== NETWORK ? " wrong-network" : ""}`} title="Onyx testnet">
            <i aria-hidden="true" /> Onyx <span>testnet</span>
          </span>
          <button className="button secondary wallet-button" type="button" onClick={wallet.connect} disabled={wallet.busy}
            title={wallet.account ? "Reconnect Adena" : undefined}>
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
          {created.kind === "clinic" ? `Open clinic #${created.id}` :
            created.kind === "transfer" ? `Review transfer #${created.id}` : `Review and share proposal #${created.id}`}
        </a>}
        {wallet.pending && <button className="button secondary" type="button" disabled={wallet.busy} onClick={wallet.refreshPending}>Check confirmation</button>}
      </div>}
      {!route.length ? <Home /> : replay ? <Replay /> : create ? <NewClinic wallet={wallet} realm={realm} /> :
        isTransfer ? <Transfers id={safeId(path[1])} wallet={wallet} refresh={refresh} clinicHref={id => clinicHref(id, realm)} /> :
        recovery && clinic ? <Recovery id={clinic} refresh={refresh} wallet={wallet} /> : isClinic && clinic ?
        <ClinicPage id={clinic} proposalId={proposal} refresh={refresh} wallet={wallet} realm={realm} /> :
        <section className="panel narrow"><h1>Page unavailable</h1><a href="/">Return to SlotSwitch →</a></section>}
    </main>
    <footer className="frame site-footer">
      <a className="wordmark" href="/"><Mark /> SlotSwitch</a>
      <nav aria-label="Footer navigation"><a href="/demo" aria-current={replay ? "page" : undefined}>Replay</a>
        <a href={GNOWEB}>View realm on Onyx <span aria-hidden="true">↗</span></a></nav>
    </footer>
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
