import { useRef, useState } from "react";
import { NETWORK } from "./chain.ts";
import "./signer-setup.css";

export type SignerBalance = { status: "idle" | "checking" | "unavailable" } |
  { status: "confirmed"; ugnot: string };

type SignerSetupProps = {
  installed: boolean | undefined;
  account?: { address: string; chainId: string };
  balance: SignerBalance;
  connecting: boolean;
  signingBlocked: boolean;
  connectionMessage?: string;
  onConnect: () => void;
  onSwitchOnyx?: () => void;
  onCheckExtension: () => void;
  onCheckBalance: () => void;
  onClose: () => void;
};

function displayTestGnot(ugnot: string) {
  const digits = ugnot.padStart(7, "0");
  const remainder = digits.slice(-6).replace(/0+$/, "");
  return digits.slice(0, -6) + (remainder ? "." + remainder : "");
}

function AddressForFaucet({ address }: { address: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setMessage("Onyx address copied.");
    } catch {
      input.current?.focus();
      input.current?.select();
      setMessage("Address selected. Copy it from the field above.");
    }
  }

  return <>
    <div className="signer-address">
      <label>
        Your public Onyx address
        <input ref={input} value={address} readOnly spellCheck={false} autoComplete="off" />
      </label>
      <button className="button secondary" type="button" onClick={() => void copyAddress()}>Copy Onyx address</button>
    </div>
    {message && <p className="caption" role="status">{message}</p>}
  </>;
}

export function SignerSetup({
  installed, account, balance, connecting, signingBlocked, connectionMessage,
  onConnect, onSwitchOnyx, onCheckExtension, onCheckBalance, onClose,
}: SignerSetupProps) {
  const onOnyx = account?.chainId === NETWORK;
  const wrongNetwork = account && !onOnyx;
  const confirmedFunds = balance.status === "confirmed" && /[1-9]/.test(balance.ugnot);
  const needsFunds = balance.status === "confirmed" && !confirmedFunds;
  const activeStep = !onOnyx ? 1 : !confirmedFunds ? 2 : 3;

  return <section id="signer-setup" className="panel signer-setup" aria-labelledby="signer-setup-title">
    <div className="signer-setup-header">
      <h2 id="signer-setup-title" tabIndex={-1}>Set up signing</h2>
      <button className="button secondary" type="button" aria-label="Close wallet setup" onClick={onClose}>Close</button>
    </div>

    <ol className="signer-steps" role="list">
      <li className="signer-step" aria-current={activeStep === 1 ? "step" : undefined}>
        <h3>Connect your wallet</h3>
        <div className="signer-step-body">
          {onOnyx ? <p className="signer-confirmed">Adena connected on Onyx testnet.</p> :
            wrongNetwork ? <>
              <p>{onSwitchOnyx ? "Approve the switch to Onyx testnet (onyx-1) in Adena." :
                "In Adena, select Onyx testnet (onyx-1), then reconnect here."}</p>
              <div className="button-row">
                <button className="button primary" type="button" disabled={connecting} onClick={onSwitchOnyx ?? onConnect}>
                  {connecting ? "Waiting for Adena…" : onSwitchOnyx ? "Switch to Onyx" : "Reconnect Adena"}
                </button>
                <a className="signer-text-action" href="https://docs.adena.app/user-guide/sidebar-menu/settings/change-network" target="_blank" rel="noreferrer">Adena network settings</a>
              </div>
            </> : installed === false ? <>
              <p>Install Adena in a desktop Chromium browser, then create or open your wallet.</p>
              <div className="button-row">
                <a className="button primary" href="https://docs.adena.app/user-guide/download" target="_blank" rel="noreferrer">Install Adena</a>
                <button className="button secondary" type="button" onClick={onCheckExtension}>Check for Adena</button>
              </div>
              <p className="caption">If you just installed it and it still isn’t detected, reload this tab.</p>
            </> : installed === undefined ? <p role="status">Checking for the Adena extension…</p> : <>
              <p>Open Adena and approve the connection to SlotSwitch. Select <strong>Onyx testnet</strong> for signing.</p>
              <button className="button primary" type="button" disabled={connecting} onClick={onConnect}>
                {connecting ? "Waiting for Adena…" : "Connect Adena"}
              </button>
            </>}
          {connectionMessage && <p className="caption" role="status">{connectionMessage}</p>}
        </div>
      </li>

      <li className="signer-step" aria-current={activeStep === 2 ? "step" : undefined}>
        <h3>Check test GNOT</h3>
        <div className="signer-step-body">
          {onOnyx && account ? <>
            <p className={confirmedFunds ? "signer-confirmed" : undefined} role="status">
              {balance.status === "confirmed" ? needsFunds ? "No test GNOT on this address yet." :
                `${displayTestGnot(balance.ugnot)} test GNOT confirmed.` :
                balance.status === "checking" ? "Checking the balance on Onyx…" :
                  balance.status === "unavailable" ? "Couldn’t verify the balance on Onyx. Try checking again." :
                    "Check the balance of this Onyx address."}
            </p>
            <AddressForFaucet key={account.address} address={account.address} />
            <p className="caption">To add funds, paste this address into the faucet, choose Onyx, and return here to check the balance.</p>
            <div className="button-row">
              <a className={`button ${needsFunds ? "primary" : "secondary"}`} href="https://faucet.gno.land/" target="_blank" rel="noreferrer">Get test GNOT</a>
              <button className={`button ${balance.status === "idle" || balance.status === "unavailable" ? "primary" : "secondary"}`}
                type="button" disabled={balance.status === "checking"} onClick={onCheckBalance}>Check test GNOT</button>
            </div>
          </> : <p>Connect an Onyx wallet to copy its public address and check its balance.</p>}
        </div>
      </li>

      <li className="signer-step" aria-current={activeStep === 3 ? "step" : undefined}>
        <h3>Review in Adena</h3>
        <div className="signer-step-body" role="status">
          {onOnyx && confirmedFunds && !signingBlocked ? <>
            <p className="signer-confirmed">Ready to review in Adena.</p>
            <p>Return to your SlotSwitch action. Adena shows the fee and any storage deposit before you approve.</p>
          </> : onOnyx && signingBlocked ? <p>Finish the current wallet request before starting another.</p> :
            <p>Connect on Onyx and confirm test GNOT first. Adena checks the exact cost of each action.</p>}
        </div>
      </li>
    </ol>
  </section>;
}
