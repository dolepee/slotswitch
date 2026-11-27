import { useEffect, useEffectEvent, useState } from "react";
import { ChainError, NETWORK, REALM, RPC, TRANSFER_REALM, findResult, normalHash, readTip, walletError } from "./chain.ts";
import type { PendingTx, TxRef } from "./chain.ts";

type Account = { address: string; chainId: string };
type WalletReply<T> = { status: string; type?: string; message?: string; data?: T };
type ContractCall = {
  type: "/vm.m_call";
  value: { caller: string; send: string; pkg_path: string; func: string; args: string[] };
};
type Adena = {
  AddEstablish(name: string, chainIds: string[]): Promise<WalletReply<unknown>>;
  GetAccount(): Promise<WalletReply<Account>>;
  DoContract(request: { messages: ContractCall[]; networkInfo: { chainId: string; rpcUrl: string } }):
    Promise<WalletReply<{ hash?: string; height?: string }>>;
};
declare global { interface Window { adena?: Adena } }

export const addressPattern = /^g1[02-9ac-hj-np-z]{38}$/;
const sessionKey = "slotswitch-onyx-pending-v1";
const creationKey = "slotswitch-onyx-creation-v1";

type Creation = { kind: "clinic" | "transfer"; id: number; account: string; realm?: string } |
  { kind: "proposal"; id: number; clinic: number; account: string; realm?: string };
const validID = (id: number | undefined): id is number => id !== undefined && Number.isSafeInteger(id) && id > 0;

export function proposalStoragePrefix(account: string, clinic: number, realm = REALM) {
  return `slotswitch-proposal:${NETWORK}:${realm}:${account}:${clinic}:`;
}

export function lastProposal(account: string, clinic: number, realm = REALM) {
  const prefix = proposalStoragePrefix(account, clinic, realm);
  try {
    let latest: number | undefined;
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const id = Number(key.slice(prefix.length));
      if (validID(id) && (latest === undefined || id > latest)) latest = id;
    }
    return latest;
  } catch { return undefined; }
}

function rememberProposal({ account, clinic, id, realm = REALM }: Extract<Creation, { kind: "proposal" }>) {
  const prefix = proposalStoragePrefix(account, clinic, realm);
  try {
    const previous = lastProposal(account, clinic, realm);
    if (previous !== undefined && previous >= id) return;
    localStorage.setItem(prefix + id, "confirmed");
    if (previous !== undefined) localStorage.removeItem(prefix + previous);
  } catch { /* The one-time confirmation link is still available. */ }
}

function wallet() {
  if (!window.adena) throw new Error("Open SlotSwitch in a browser with the Adena extension.");
  return window.adena;
}

async function selectedAccount() {
  const response = await wallet().GetAccount();
  if (response.status !== "success" || !response.data || !addressPattern.test(response.data.address)) {
    throw new Error(response.message || "Unlock Adena and choose an account.");
  }
  return response.data;
}

function readPending(): PendingTx | null {
  try { return JSON.parse(sessionStorage.getItem(sessionKey) || "null"); }
  catch { return null; }
}

function readCreation(): Creation | null {
  try {
    const value: Creation | null = JSON.parse(sessionStorage.getItem(creationKey) || "null");
    if (!value || !validID(value.id) || !addressPattern.test(value.account)) return null;
    if (value.realm && value.realm !== REALM && value.realm !== TRANSFER_REALM) return null;
    if (value.kind === "clinic" || (value.kind === "transfer" && value.realm === TRANSFER_REALM) ||
        (value.kind === "proposal" && validID(value.clinic))) return value;
  } catch { /* The current tab can still track a new creation. */ }
  return null;
}

function remember(key: string, value: PendingTx | Creation | null) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch { /* The current tab still tracks the action. */ }
}

interface Message { text: string; ref?: TxRef; error?: boolean; installAdena?: boolean }
type Confirmed = { ref: TxRef; returnID?: number };

export function useWallet(onConfirmed: () => void, defaultRealm = REALM) {
  const [account, setAccount] = useState<Account>();
  const [pending, setPending] = useState<PendingTx | null>(readPending);
  const [creation, setCreation] = useState<Creation | null>(readCreation);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>();

  function clearCreation() {
    if (creation?.kind === "proposal") rememberProposal(creation);
    remember(creationKey, null);
    setCreation(null);
  }

  async function connect() {
    if (!window.adena) {
      setMessage({ text: "After installing Adena, reload SlotSwitch and connect your Onyx test account.",
        error: true, installAdena: true });
      return;
    }
    setBusy(true);
    setMessage(undefined);
    try {
      let selected: Account;
      try {
        selected = await selectedAccount();
      } catch (accountError) {
        const reply = await wallet().AddEstablish("SlotSwitch", [NETWORK]);
        if (reply.type === "ALREADY_CONNECTED") throw accountError;
        if (reply.status !== "success") throw new Error(reply.message || "Adena did not connect.");
        selected = await selectedAccount();
      }
      setAccount(selected);
      if (selected.chainId !== NETWORK) {
        setMessage({ text: "Switch Adena to Onyx, then press Connect again.", error: true });
      }
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "Adena did not connect.", error: true });
    } finally {
      setBusy(false);
    }
  }

  async function resolve(tx: PendingTx, retries: number): Promise<Confirmed | undefined> {
    for (let attempt = 0; attempt < retries; attempt++) {
      const response = await findResult(tx).catch(() => null);
      if (response) {
        const id = response.returnID;
        // Pending confirmations created before this metadata was added still recover their link.
        const kind = tx.creation ?? (tx.action === "Clinic draft" ? "clinic" :
          tx.action === "Exchange proposal" ? "proposal" : undefined);
        if (!response.error && validID(id)) {
          const realm = tx.realm ?? REALM;
          const created: Creation | undefined = kind === "clinic" ? { kind, id, account: tx.account, realm } :
            kind === "proposal" && validID(tx.clinic) ? { kind, id, clinic: tx.clinic, account: tx.account, realm } :
            kind === "transfer" && realm === TRANSFER_REALM ? { kind, id, account: tx.account, realm } : undefined;
          if (created) {
            if (created.kind === "proposal") rememberProposal(created);
            remember(creationKey, created);
            setCreation(created);
          }
        }
        remember(sessionKey, null);
        setPending(null);
        setMessage({ text: response.error || `${tx.action} confirmed in block ${response.ref.height.toLocaleString()}.`,
          ref: response.ref, error: Boolean(response.error) });
        onConfirmed();
        return response.error ? undefined : response;
      }
      if (attempt < retries - 1) await new Promise(resolve => setTimeout(resolve, 2200));
    }
    setMessage({ text: "The transaction is still pending. Check confirmation before trying the action again." });
  }

  async function refreshPending() {
    if (!pending || busy) return;
    setBusy(true);
    setMessage({ text: "Checking the transaction on Onyx." });
    try { await resolve(pending, 1); }
    finally { setBusy(false); }
  }

  const restoreConfirmation = useEffectEvent(() => { void refreshPending(); });
  useEffect(() => { restoreConfirmation(); }, []);

  async function send(func: string, args: (string | number | boolean)[], action: string, clinic?: number, realm = defaultRealm) {
    if (busy || pending || !account) return;
    setBusy(true);
    setMessage(undefined);
    try {
      if (realm !== REALM && realm !== TRANSFER_REALM) throw new ChainError("Unknown SlotSwitch realm.");
      const active = await selectedAccount();
      setAccount(active);
      if (active.chainId !== NETWORK) throw new ChainError("Switch Adena to Onyx before signing.");
      if (active.address !== account.address) throw new ChainError("Your wallet changed. Review the action and try again.");
      const tip = await readTip();
      setMessage({ text: `Review ${action.toLowerCase()} in Adena.` });
      const reply = await wallet().DoContract({
        messages: [{ type: "/vm.m_call",
          value: { caller: active.address, send: "", pkg_path: realm, func, args: args.map(String) } }],
        networkInfo: { chainId: NETWORK, rpcUrl: RPC },
      });
      if (reply.status !== "success") throw new Error(reply.message || "The wallet did not submit the action.");
      if (!reply.data?.hash) throw new ChainError("Adena returned no transaction hash. Refresh the state before retrying.");
      const lastTip = await readTip().catch(() => tip);
      const tx: PendingTx = { hash: normalHash(reply.data.hash), start: Math.max(tip.height, lastTip.height - 6),
        hint: Number(reply.data.height) || undefined, account: active.address, action, clinic, realm,
        creation: func === "Create" ? "clinic" : func === "Propose" ? "proposal" :
          func === "ProposeTransfer" && realm === TRANSFER_REALM ? "transfer" : undefined };
      remember(sessionKey, tx);
      if (tx.creation) clearCreation();
      setPending(tx);
      setMessage({ text: "Transaction submitted. Waiting for Onyx confirmation." });
      return await resolve(tx, 6);
    } catch (error) {
      setMessage({ text: error instanceof ChainError ? error.message : walletError(error instanceof Error ? error.message : ""),
        error: true });
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  const confirmedCreation = creation && (creation.realm ?? REALM) === defaultRealm &&
    (!account || account.address === creation.account) ? creation : null;
  return { account, busy, pending, creation: confirmedCreation, clearCreation, message, connect, send, refreshPending,
    ready: account?.chainId === NETWORK && !busy && !pending };
}

export type Wallet = ReturnType<typeof useWallet>;
