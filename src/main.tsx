import { useState } from "react";
import { createRoot } from "react-dom/client";
import { NETWORK, REALM, RELEASE_REALM, TRANSFER_REALM, blockLink, shortAddress, txLink } from "./chain.ts";
import { ClinicPage, NewClinic } from "./ClinicApp.tsx";
import { ExchangeMap } from "./ExchangeMap.tsx";
import { Replay } from "./Replay.tsx";
import { Recovery } from "./Recovery.tsx";
import { RecoveryExample } from "./RecoveryExample.tsx";
import { Transfers } from "./Transfers.tsx";
import { useWallet } from "./wallet.ts";
import type { Wallet } from "./wallet.ts";
import { allowClinicLink, clinicHref, proposalHref, transferRoot } from "./routes.ts";
import "./style.css";

const safeId = (value: string | undefined) =>
  value && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : undefined;
const transfersEnabled = import.meta.env.VITE_TRANSFERS_ENABLED !== "false";
const v3Enabled = import.meta.env.VITE_SLOTSWITCH_V3 === "true";
const currentRealm = v3Enabled ? RELEASE_REALM : REALM;
const currentTransfer = v3Enabled ? RELEASE_REALM : TRANSFER_REALM;
const currentNew = v3Enabled ? "/v3/new" : "/new";

function Mark() {
  return <span className="mark" aria-hidden="true"><i /><i /></span>;
}

function Home() {
  const [clinicError, setClinicError] = useState("");
  return <div className="hero">
    <div className="hero-intro">
      <h1>Recover a full <span>clinic schedule.</span></h1>
      <p className="hero-lead">Find exchanges across mentor desks. Each team approves its exact move, and both desks share the confirmed roster.</p>
      <a className="button primary hero-example" href="/example">Try schedule recovery <span aria-hidden="true">→</span></a>
    </div>
    <section className="access" id="clinic-access" aria-labelledby="access-title">
      <h2 id="access-title">Find your appointment</h2>
      <p className="muted" id="clinic-help">Paste the link from your desk, or enter its clinic number and version.</p>
      <form className="access-form" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const value = String(data.get("clinic")).trim();
        const link = allowClinicLink(value, location.origin, v3Enabled);
        if (link) { window.location.assign(link); return; }
        const id = safeId(value);
        const realm = String(data.get("version"));
        if (id && realm) { window.location.assign(clinicHref(id, realm)); return; }
        setClinicError(id ? "Choose the version shown on your clinic link." : "Enter a SlotSwitch clinic link or a valid clinic number.");
      }}>
        <label>Clinic link or number<input name="clinic" required placeholder="Paste link or enter number"
          aria-invalid={Boolean(clinicError) || undefined}
          aria-describedby={clinicError ? "clinic-help clinic-error" : "clinic-help"}
          onChange={() => setClinicError("")} /></label>
        <label>Version for numbers<select name="version" defaultValue="" onChange={() => setClinicError("")}>
          <option value="">Choose a version</option>
          {v3Enabled && <option value={RELEASE_REALM}>Current clinics (V3)</option>}
          {transfersEnabled && <option value={TRANSFER_REALM}>Transfer clinics (V2)</option>}
          <option value={REALM}>Original clinics (V1)</option>
        </select></label>
        <button className="button primary">Open clinic <span aria-hidden="true">→</span></button>
        {clinicError && <p className="form-message" role="status" id="clinic-error">{clinicError}</p>}
      </form>
      <div className="access-desk"><span>Running a mentor desk?</span><a className="text-action" href={currentNew}>Create a clinic <span aria-hidden="true">→</span></a></div>
    </section>
    <ExchangeMap />
  </div>;
}

function WalletStatus({ wallet, creationLink }: { wallet: Wallet; creationLink?: string }) {
  const [hashInput, setHashInput] = useState("");
  const { message, pending, creation } = wallet;
  if (!message && !pending && !creationLink) return null;
  const hash = pending?.hash ?? pending?.candidate ?? message?.ref?.hash;
  return <div className={"notice wallet-status" + (message?.error ? " error" : "")}>
    <div className="wallet-status-copy" role="status">
      <span>{message?.text || (creationLink ? "Confirmed on Onyx." : "Checking the last transaction on Onyx.")}</span>
      {message?.installAdena && <a href="https://docs.adena.app/user-guide/download" target="_blank" rel="noreferrer">Install Adena</a>}
      {message?.ref && <a href={blockLink(message.ref.height)} target="_blank" rel="noreferrer">Inspect block ↗</a>}
      {hash && <a href={txLink(hash)} title={hash} target="_blank" rel="noreferrer">Transaction {hash.slice(0, 10)}…{hash.slice(-6)} ↗</a>}
    </div>
    {creationLink && creation && <a className="button primary" href={creationLink} onClick={wallet.clearCreation}>
      {creation.kind === "clinic" ? `Open clinic #${creation.id}` :
        creation.kind === "transfer" ? `Review transfer #${creation.id}` : `Review and share proposal #${creation.id}`}
    </a>}
    {pending && hash && <button className="button secondary" type="button" disabled={wallet.busy}
      onClick={wallet.refreshPending}>Check confirmation</button>}
    {pending && !pending.hash && !wallet.busy && <form className="wallet-reconcile" onSubmit={event => {
      event.preventDefault();
      void wallet.reconcilePending(hashInput.trim());
    }}>
      <label>Hash from Adena<input value={hashInput} onChange={event => setHashInput(event.target.value)} required autoComplete="off" /></label>
      <button className="button secondary">Verify transaction</button>
    </form>}
  </div>;
}

function App() {
  const [refresh, setRefresh] = useState(0);
  const path = location.pathname.split("/").filter(Boolean);
  const versioned = (path[0] === "v3" && v3Enabled) || (path[0] === "v2" && transfersEnabled);
  const route = versioned ? path.slice(1) : path;
  const isTransfer = transfersEnabled && route[0] === "transfers" && (route.length === 1 || (route.length === 2 && safeId(route[1])));
  const create = route.length === 1 && route[0] === "new";
  const realm = versioned ? (path[0] === "v3" ? RELEASE_REALM : TRANSFER_REALM) :
    isTransfer ? TRANSFER_REALM : create ? currentRealm : REALM;
  const connectedWallet = useWallet(() => setRefresh(previous => previous + 1), realm);
  const archive = v3Enabled && realm !== RELEASE_REALM;
  const wallet = archive ? { ...connectedWallet, ready: false, send: async () => undefined } : connectedWallet;
  const clinic = safeId(route[1]);
  const proposal = safeId(route[3]);
  const isClinic = route[0] === "clinic" && clinic && (route.length === 2 || (route.length === 4 && route[2] === "proposal" && proposal));
  const recovery = route.length === 3 && route[0] === "clinic" && clinic && route[2] === "recovery";
  const replay = route.length === 1 && route[0] === "demo";
  const example = route.length === 1 && route[0] === "example";
  const created = wallet.creation;
  const creationLink = created?.kind === "clinic" && create ? clinicHref(created.id, realm) :
    created?.kind === "proposal" && isClinic && route.length === 2 && created.clinic === clinic ?
      proposalHref(created.clinic, created.id, realm) :
      created?.kind === "transfer" && isTransfer && route.length === 1 ? `${transferRoot(realm)}/${created.id}` : undefined;
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header className="site-header">
      <div className="frame bar">
        <a className="wordmark" href="/" aria-label="SlotSwitch home"><Mark /> SlotSwitch</a>
        <nav aria-label="Main navigation">
          <a href="/#clinic-access" aria-current={isClinic ? "page" : undefined}>Find a clinic</a>
          <a href={currentNew} aria-current={create ? "page" : undefined}>Create clinic</a>
          {transfersEnabled && <a href={transferRoot(currentTransfer)} aria-current={isTransfer ? "page" : undefined}>Transfers</a>}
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
      <WalletStatus wallet={connectedWallet} creationLink={creationLink} />
      {archive && (isClinic || isTransfer || recovery || create) && <p className="notice">This clinic version is available for its historical roster and receipts. <a href={currentNew}>Create a current clinic</a></p>}
      {!route.length ? <Home /> : example ? <RecoveryExample /> : replay ? <Replay /> : create && !archive ? <NewClinic wallet={wallet} realm={realm} /> :
        isTransfer ? <Transfers id={safeId(route[1])} wallet={wallet} refresh={refresh} realm={realm} readOnly={archive} /> :
        recovery && clinic ? <Recovery id={clinic} refresh={refresh} wallet={wallet} realm={realm} readOnly={archive} /> : isClinic && clinic ?
        <ClinicPage id={clinic} proposalId={proposal} refresh={refresh} wallet={wallet} realm={realm} readOnly={archive} /> :
        <section className="panel narrow"><h1>Page unavailable</h1><a href="/">Return to SlotSwitch →</a></section>}
    </main>
    <footer className="frame site-footer">
      <a className="wordmark" href="/"><Mark /> SlotSwitch</a>
      <nav aria-label="Footer navigation"><a href="/example" aria-current={example ? "page" : undefined}>Recovery example</a>
        <a href="/demo" aria-current={replay ? "page" : undefined}>Replay</a>
        <a href={`https://onyx.testnets.gno.land/${currentRealm.slice("gno.land/".length)}`}>View realm on Onyx <span aria-hidden="true">↗</span></a></nav>
    </footer>
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
