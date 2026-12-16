import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { CONSENT_REALM, NETWORK, REALM, RECOVERY_REALM, RELEASE_REALM, TRANSFER_REALM, blockLink, hasTransactionIntent, readOnyxBalance, realmForVersion, shortAddress, txLink } from "./chain.ts";
import type { RealmVersion } from "./chain.ts";
import { ClinicPage, NewClinic } from "./ClinicApp.tsx";
import { ExchangeMap } from "./ExchangeMap.tsx";
import { Replay } from "./Replay.tsx";
import { Practice } from "./Practice.tsx";
import { Recovery } from "./Recovery.tsx";
import { RecoveryExample, featuredRecoveryReceipt, recoveryExampleHref } from "./RecoveryExample.tsx";
import { SignerSetup } from "./SignerSetup.tsx";
import type { SignerBalance } from "./SignerSetup.tsx";
import { Transfers } from "./Transfers.tsx";
import { useWallet } from "./wallet.ts";
import type { Wallet } from "./wallet.ts";
import { allowClinicLink, clinicHref, proposalHref, realmPrefix, transferRoot } from "./routes.ts";
import { v3Enabled, v4Enabled, v5Enabled } from "./deployment.ts";
import "./style.css";
import { UnifiedHeader, UnifiedFooter } from "./UnifiedChrome.tsx";

const safeId = (value: string | undefined) =>
  value && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : undefined;
const transfersEnabled = import.meta.env.VITE_TRANSFERS_ENABLED !== "false";
const enabledVersions: RealmVersion[] = [1];
if (transfersEnabled) enabledVersions.push(2);
if (v3Enabled) enabledVersions.push(3);
if (v4Enabled) enabledVersions.push(4);
if (v5Enabled) enabledVersions.push(5);
const currentRealm = v5Enabled ? CONSENT_REALM : v4Enabled ? RECOVERY_REALM : v3Enabled ? RELEASE_REALM : REALM;
const currentTransfer = v3Enabled ? currentRealm : TRANSFER_REALM;
const currentNew = realmPrefix(currentRealm) + "/new";
const headerLinks = {createHref: currentNew, transfers: transfersEnabled ? transferRoot(currentTransfer) : undefined};

function Mark() {
  return <span className="mark" aria-hidden="true"><i /><i /></span>;
}

function Home() {
  const [clinicError, setClinicError] = useState("");
  return <div className="hero">
    <div className="hero-intro">
      <div>
        <p className="ss-kicker">Booth Rescue · Mentor clinics</p><h1>Make room. <span>Keep every booking.</span></h1>
        <p className="hero-lead">Two desks have one shared roster. Veto one route and use the other approved route to fit in a waitlisted team without taking anyone’s booking away.</p>
        <a className="button primary hero-example" href="/booth-rescue/">Try Booth Rescue <span aria-hidden="true">→</span></a>
        <p><a className="text-action" href="https://onyx.testnets.gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/booth_rescue/slotswitch/v1:1">Open the signed Onyx roster <span aria-hidden="true">→</span></a> · <a className="text-action" href="/booth-rescue-proof.html">Read the receipts</a></p>
      </div>
    <section className="access" id="clinic-access" aria-labelledby="access-title">
      <h2 id="access-title" tabIndex={-1}>Find your appointment</h2>
      <p className="muted" id="clinic-help">Paste the clinic link from your desk, or enter its number.</p>
      <form className="access-form" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const value = String(data.get("clinic")).trim();
        const link = allowClinicLink(value, location.origin, enabledVersions);
        if (link) { window.location.assign(link); return; }
        const id = safeId(value);
        const realm = String(data.get("version"));
        if (id && enabledVersions.some(version => realmForVersion(version) === realm)) {
          window.location.assign(clinicHref(id, realm));
          return;
        }
        setClinicError("Enter a SlotSwitch clinic link or a valid clinic number.");
      }}>
        <label>Clinic link or number<input name="clinic" required placeholder="Paste link or enter number"
          aria-invalid={Boolean(clinicError) || undefined}
          aria-describedby={clinicError ? "clinic-help clinic-error" : "clinic-help"}
          onChange={() => setClinicError("")} /></label>
        <label>Clinic version<select name="version" defaultValue={currentRealm} onChange={() => setClinicError("")}>
          {[...enabledVersions].reverse().map(version => {
            const realm = realmForVersion(version);
            return <option key={version} value={realm}>{realm === currentRealm ? "Current clinics" : "Earlier clinics"} (V{version})</option>;
          })}
        </select></label>
        <button className="button primary">Open clinic <span aria-hidden="true">→</span></button>
        {clinicError && <p className="form-message" role="status" id="clinic-error">{clinicError}</p>}
      </form>
      <div className="access-desk"><span>Running a mentor desk?</span><a className="text-action" href={currentNew}>Create a clinic <span aria-hidden="true">→</span></a></div>
    </section>
    </div>
        <div className="ss-practice-links"><a href="/practice"><strong>Clinic practice</strong><span>Withdraw and recover an exchange.</span></a><a href={recoveryExampleHref}><strong>Earlier recovery example</strong><span>Replay the separate clinic rotation.</span></a></div>
    <section className="ss-record-grid" aria-label="How the clinic works"><ExchangeMap />
      {v4Enabled && <section className="hero-proof" aria-labelledby="hero-proof-title">
        <p className="ss-kicker">FIELD RECORD / CLINIC 04</p><h2 id="hero-proof-title">Four bookings recovered.</h2>
        <p>Pair swaps matched none of these requests. All four bookings moved together, and the other eight stayed in place.</p>
        <a className="text-action" href={featuredRecoveryReceipt}>Read the confirmed Onyx receipt <span aria-hidden="true">→</span></a>
        <p className="hero-proof-source">{v5Enabled ? "Synthetic V5 Clinic #4 on Onyx testnet" : "Synthetic clinic on Onyx testnet"}</p>
      </section>}
    </section>
  </div>;
}

function WalletStatus({ wallet, creationLink, setupOpen }: { wallet: Wallet; creationLink?: string; setupOpen: boolean }) {
  const [hashInput, setHashInput] = useState("");
  const { message, pending, creation } = wallet;
  if (!message && !pending && !creationLink) return null;
  if (setupOpen && message?.walletSetup && !pending && !creationLink) return null;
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
    {pending && (hash || hasTransactionIntent(pending)) && <button className="button secondary" type="button" disabled={wallet.busy}
      onClick={wallet.refreshPending}>{hash ? "Check confirmation" : pending.calls ? "Find batch on Onyx" : "Find transaction on Onyx"}</button>}
    {pending && !pending.hash && hasTransactionIntent(pending) && !wallet.busy && <form className="wallet-reconcile" onSubmit={event => {
      event.preventDefault();
      void wallet.reconcilePending(hashInput.trim());
    }}>
      <label>Hash from Adena<input value={hashInput} onChange={event => setHashInput(event.target.value)} required autoComplete="off" /></label>
      <button className="button secondary">Verify transaction</button>
    </form>}
    {pending?.calls && !wallet.busy && <details className="wallet-retry">
      <summary>Check before retrying setup</summary>
      <p className="caption">Check Adena’s activity first. If a transaction is still pending, use the confirmation check above. Refreshing the roster lets you review any remaining rows before you sign again.</p>
      <button className="button secondary" type="button" onClick={wallet.reviewSetupForRetry}>Refresh roster and allow retry</button>
    </details>}
    {pending && wallet.canReviewDismissedRequest && <DismissedRequest key={`${pending.account}:${pending.start}:${pending.method}`} wallet={wallet} />}
  </div>;
}

function DismissedRequest({ wallet }: { wallet: Wallet }) {
  const [closedWithoutApproving, setClosedWithoutApproving] = useState(false);
  return <details className="wallet-retry">
    <summary>Closed Adena without approving?</summary>
    <p className="caption">If Adena shows a transaction for this request, verify its hash above. Onyx can check recent confirmed blocks before you review the action again.</p>
    <label className="wallet-retry-check">
      <input type="checkbox" checked={closedWithoutApproving} disabled={wallet.busy}
        onChange={event => setClosedWithoutApproving(event.currentTarget.checked)} />
      I closed the request without approving and checked Adena activity.
    </label>
    <button className="button secondary" type="button" disabled={!closedWithoutApproving || wallet.busy}
      onClick={() => void wallet.reviewDismissedRequest(closedWithoutApproving)}>Check Onyx and unlock</button>
  </details>;
}

function useSignerBalance(address: string | undefined, walletRevision: number) {
  const [request, setRequest] = useState(0);
  const [read, setRead] = useState<{ address: string; request: number; walletRevision: number; balance: SignerBalance }>();
  const check = useCallback(() => setRequest(previous => previous + 1), []);
  useEffect(() => {
    if (!address) {
      setRead(undefined);
      return;
    }
    let current = true;
    function save(balance: SignerBalance) {
      if (current && address) setRead({ address, request, walletRevision, balance });
    }
    void readOnyxBalance(address).then(ugnot => save({ status: "confirmed", ugnot }), () => save({ status: "unavailable" }));
    window.addEventListener("focus", check);
    return () => { current = false; window.removeEventListener("focus", check); };
  }, [address, check, request, walletRevision]);
  const balance: SignerBalance = !address ? { status: "idle" } :
    read?.address === address && read.request === request && read.walletRevision === walletRevision ? read.balance :
      { status: "checking" };
  return { balance, check };
}

function App() {
  if (location.pathname === "/practice" || location.pathname === "/practice/") return <><a className="skip" href="#main">Skip to content</a><UnifiedHeader {...headerLinks} /><main className="frame main" id="main"><Practice /></main><UnifiedFooter /></>;
  return <LiveApp />;
}

function LiveApp() {
  const [refresh, setRefresh] = useState(0);
  const [setupOpen, setSetupOpen] = useState(false);
  const [installed, setInstalled] = useState(() => Boolean(window.adena));
  const setupButton = useRef<HTMLButtonElement>(null);
  const setupTrigger = useRef<HTMLElement | null>(null);
  const path = location.pathname.split("/").filter(Boolean);
  const versioned = enabledVersions.find(version => version > 1 && path[0] === `v${version}`);
  // Static proof pages have no build flags. Keep their current transfer alias
  // separate from the historical unversioned transfer links and IDs.
  const currentTransferOverview = transfersEnabled && path.length === 2 &&
    path[0] === "transfers" && path[1] === "current";
  const route = currentTransferOverview ? ["transfers"] : versioned ? path.slice(1) : path;
  const isTransfer = transfersEnabled && route[0] === "transfers" && (route.length === 1 || (route.length === 2 && safeId(route[1])));
  const create = route.length === 1 && route[0] === "new";
  const realm = versioned ? realmForVersion(versioned) : currentTransferOverview ? currentTransfer :
    isTransfer ? TRANSFER_REALM : create ? currentRealm : REALM;
  const connectedWallet = useWallet(() => setRefresh(previous => previous + 1), realm, setupOpen);
  const onyxAddress = connectedWallet.account?.chainId === NETWORK ? connectedWallet.account.address : undefined;
  const { balance, check: checkBalance } = useSignerBalance(onyxAddress, refresh);
  const walletFunded = balance.status === "confirmed" && balance.ugnot !== "0";
  const needsTestGnot = balance.status === "confirmed" && !walletFunded;
  const walletSetupLabel = connectedWallet.pending ? "Wallet pending" :
    onyxAddress && connectedWallet.ready && walletFunded ? "Wallet ready" :
      needsTestGnot ? "Get test GNOT" : "Wallet setup";

  function checkExtension() {
    setInstalled(Boolean(window.adena));
  }

  useEffect(() => {
    window.addEventListener("load", checkExtension);
    window.addEventListener("focus", checkExtension);
    const timer = window.setTimeout(checkExtension, 500);
    return () => {
      window.removeEventListener("load", checkExtension);
      window.removeEventListener("focus", checkExtension);
      window.clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    if (setupOpen) document.getElementById("signer-setup-title")?.focus();
  }, [setupOpen]);
  useEffect(() => {
    if (window.location.pathname !== "/" || window.location.hash !== "#wallet-setup") return;
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    setupTrigger.current = setupButton.current;
    setSetupOpen(true);
  }, []);


  function openSetup() {
    if (!setupOpen && document.activeElement instanceof HTMLElement) setupTrigger.current = document.activeElement;
    checkExtension();
    setSetupOpen(true);
  }

  function closeSetup() {
    setSetupOpen(false);
    window.requestAnimationFrame(() => {
      const trigger = setupTrigger.current;
      if (trigger?.isConnected && !trigger.matches(":disabled")) trigger.focus();
      else setupButton.current?.focus();
    });
  }

  async function connectFromAction() {
    openSetup();
    if (window.adena) await connectedWallet.connect();
  }

  const archive = v3Enabled && realm !== currentRealm;
  const wallet = { ...connectedWallet, connect: connectFromAction,
    ready: connectedWallet.ready && !needsTestGnot && !archive,
    ...(archive && { send: async () => undefined, sendBatch: async () => undefined }) };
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
    <UnifiedHeader {...headerLinks} wallet={          <button id="wallet-controls" ref={setupButton} className="button secondary wallet-button" type="button"
            onClick={setupOpen ? closeSetup : openSetup} aria-expanded={setupOpen} aria-controls={setupOpen ? "signer-setup" : undefined}
            title={connectedWallet.account ? `Adena account ${shortAddress(connectedWallet.account.address)}` : undefined}>
            {walletSetupLabel}
          </button>} />

    <main className="frame main" id="main">
      {route.length > 0 && <div className="ss-workspace-label"><span>{isTransfer ? "Transfers" : recovery ? "Recovery workspace" : isClinic ? proposal ? "Proposal review" : "Clinic roster" : create ? "Desk setup" : "Evidence library"}</span><small>{archive && (isClinic || recovery || isTransfer) ? "Historical record · read only" : "Onyx testnet"}</small></div>}
      {setupOpen && <SignerSetup installed={installed} account={connectedWallet.account} balance={balance}
        connecting={connectedWallet.busy} signingBlocked={!connectedWallet.ready}
        connectionMessage={connectedWallet.message?.walletSetup ? connectedWallet.message.text : undefined}
        onConnect={connectedWallet.connect}
        onSwitchOnyx={typeof window.adena?.SwitchNetwork === "function" ? connectedWallet.switchToOnyx : undefined}
        onCheckExtension={checkExtension} onCheckBalance={checkBalance} onClose={closeSetup} />}
      <WalletStatus wallet={connectedWallet} creationLink={creationLink} setupOpen={setupOpen} />
      {archive && (isClinic || isTransfer || recovery || create) && <p className="notice">This clinic version is available for its historical roster and receipts. <a href={currentNew}>Create a current clinic</a></p>}
      {!route.length ? <Home /> : example ? <RecoveryExample /> : replay ? <Replay /> : create && !archive ? <NewClinic wallet={wallet} realm={realm} /> :
        isTransfer ? <Transfers id={safeId(route[1])} wallet={wallet} refresh={refresh} realm={realm} readOnly={archive} /> :
        recovery && clinic ? <Recovery id={clinic} refresh={refresh} wallet={wallet} realm={realm} readOnly={archive} /> : isClinic && clinic ?
        <ClinicPage id={clinic} proposalId={proposal} refresh={refresh} wallet={wallet} realm={realm} readOnly={archive} /> :
        <section className="panel narrow"><h1>Page unavailable</h1><a href="/">Return to SlotSwitch →</a></section>}
    </main>
    <UnifiedFooter />
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
