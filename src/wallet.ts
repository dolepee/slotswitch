import { useEffect, useEffectEvent, useRef, useState } from "react";
import { addressPattern, ChainError, NETWORK, REALM, RPC, findResult, hasBookingConfirmation, hasRecoveryWorkspace, hasTransactionIntent, isSlotSwitchRealm, normalHash, readRecoverySchedule, readTip, versionForRealm } from "./chain.ts";
import type { IntendedCall, PendingTx, TxRef } from "./chain.ts";

type Account = { address: string; chainId: string };
type WalletReply<T> = { status: string; type?: string; message?: string; data?: T };
type WalletPending = PendingTx & { hadWalletHash?: boolean };
type SetupCall = { method: string; args: (string | number | boolean)[] };
type ContractCall = {
  type: "/vm.m_call";
  value: { caller: string; send: string; pkg_path: string; func: string; args: string[] };
};
type Adena = {
  AddEstablish(name: string, chainIds: string[]): Promise<WalletReply<unknown>>;
  GetAccount(): Promise<WalletReply<Account>>;
  SwitchNetwork?(chainId: string): Promise<WalletReply<unknown>>;
  DoContract(request: { messages: ContractCall[]; networkInfo: { chainId: string; rpcUrl: string } }):
    Promise<WalletReply<{ hash?: string; height?: string | number }>>;
};
declare global { interface Window { adena?: Adena } }

export { addressPattern } from "./chain.ts";
const sessionKey = "slotswitch-onyx-pending-v1";
const creationKey = "slotswitch-onyx-creation-v1";
const authorizationKey = "slotswitch-adena-authorized";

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
  if (response.status !== "success" || !response.data || !addressPattern.test(response.data.address) ||
      typeof response.data.chainId !== "string") {
    throw new Error(response.message || "Unlock Adena and choose an account.");
  }
  return response.data;
}

function supportsTransfer(realm: string) {
  const version = versionForRealm(realm);
  return version !== undefined && version >= 2;
}

function isSetupBatch(value: unknown, clinic: number | undefined, realm: string | undefined): value is IntendedCall[] {
  if (!realm || !hasRecoveryWorkspace(realm) || !validID(clinic) || !Array.isArray(value) || value.length < 1 || value.length > 12) return false;
  const method = value[0]?.method;
  return (method === "Enroll" || method === "Issue") && value.every(call => call?.method === method &&
    Array.isArray(call.args) && call.args.length === 3 && call.args[0] === String(clinic) &&
    call.args.every((arg: unknown) => typeof arg === "string"));
}

function readPending(): WalletPending | null {
  try {
    const value: WalletPending | null = JSON.parse(sessionStorage.getItem(sessionKey) || "null");
    if (!value || !addressPattern.test(value.account) || typeof value.action !== "string" ||
        !Number.isSafeInteger(value.start) || value.start < 0 || (value.realm && !isSlotSwitchRealm(value.realm))) return null;
    const batch = isSetupBatch(value.calls, value.clinic, value.realm);
    if (value.calls !== undefined && !batch) return null;
    const hasIntent = batch || Boolean(value.realm && typeof value.method === "string" &&
      Array.isArray(value.args) && value.args.every(arg => typeof arg === "string"));
    const hash = value.hash ? normalHash(value.hash) : undefined;
    if (!hash && !hasIntent) return null;
    return { ...value, hash, hadWalletHash: value.hadWalletHash === true || Boolean(hash),
      candidate: !hash && hasIntent && value.candidate ? normalHash(value.candidate) : undefined,
      hint: validID(value.hint) ? value.hint : undefined, hintChecked: value.hintChecked === true,
      nextHeight: validID(value.nextHeight) && value.nextHeight >= value.start ? value.nextHeight : undefined,
      locatedHeight: validID(value.locatedHeight) ? value.locatedHeight : undefined };
  } catch { return null; }
}

function readCreation(): Creation | null {
  try {
    const value: Creation | null = JSON.parse(sessionStorage.getItem(creationKey) || "null");
    if (!value || !validID(value.id) || !addressPattern.test(value.account)) return null;
    if (value.realm && !isSlotSwitchRealm(value.realm)) return null;
    if (value.kind === "clinic" || (value.kind === "transfer" && value.realm && supportsTransfer(value.realm)) ||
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

type MessageStage = "review" | "checking" | "unknown" | "unconfirmed" | "confirmed" | "refused" | "failed" | "error";
type PendingState = "checking" | "unconfirmed" | "unknown";
interface Message { text: string; stage: MessageStage; ref?: TxRef; error?: boolean; installAdena?: boolean; walletSetup?: boolean }
type Confirmed = { ref: TxRef; returnID?: number };
type TransactionSearch = Awaited<ReturnType<typeof findResult>>;

// These methods operate on a specific booking or proposal, or the realm
// rejects a duplicate request. Creating a new clinic has neither property.
const reviewableSingleMethods = new Set([
  "Enroll", "Accept", "Issue", "OfferSlot", "AssignSlot", "CancelSlot", "ProposeMember", "ApproveMember", "WithdrawMember",
  "Propose", "ProposeCycle", "Approve", "ApproveAndSettle", "Settle", "Withdraw",
  "ProposeTransfer", "ApproveTransfer", "SettleTransfer", "CancelTransfer",
]);

export function canReviewDismissedRequest(tx: WalletPending | null): tx is WalletPending {
  return Boolean(tx?.realm && hasRecoveryWorkspace(tx.realm) && tx.creation !== "clinic" && tx.method &&
    (reviewableSingleMethods.has(tx.method) || (tx.method === "ConfirmBooking" && hasBookingConfirmation(tx.realm))) &&
    tx.args && !tx.calls && !tx.hash && !tx.hadWalletHash && !tx.candidate && tx.hint === undefined && tx.locatedHeight === undefined);
}

export async function scanDismissedRequest(tx: WalletPending, head: number): Promise<{
  pending: WalletPending; search?: TransactionSearch; reachedHead: boolean;
}> {
  let pending = tx;
  if (!canReviewDismissedRequest(tx) || head < tx.start + 1) return { pending, reachedHead: false };
  for (let index = 0; index < 3; index++) {
    const search = await findResult(pending);
    const next = { ...pending, ...search.progress };
    if (search.result || search.unavailable || search.mismatch || next.locatedHeight !== undefined) {
      return { pending: next, search, reachedHead: false };
    }
    if (next.nextHeight !== undefined && next.nextHeight > head) return { pending: next, search, reachedHead: true };
    if (next.nextHeight === pending.nextHeight) return { pending: next, search, reachedHead: false };
    pending = next;
  }
  return { pending, reachedHead: false };
}

function refusedByWallet(type: string | undefined) {
  // Adena also reports TRANSACTION_REJECTED if its popup closes after
  // broadcasting but before the result reaches this tab.
  return type === "SIGN_REJECTED" || type === "USER_REJECTED";
}

function refusedBeforeSigning(type: string | undefined) {
  return type !== undefined && ["INVALID_FORMAT", "UNESTABLISHED", "INVALID_NETWORK", "UNSUPPORTED_CHAIN"].includes(type);
}

const unknownSubmission = "Adena did not return a confirmation. Find this request on Onyx or verify its hash from Adena activity.";

async function waitForSubmission<T>(reply: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([reply, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(unknownSubmission)), 120_000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

export function useWallet(onConfirmed: () => void, defaultRealm = REALM, watchSetup = false) {
  const [account, setAccount] = useState<Account>();
  const [pending, setPending] = useState<WalletPending | null>(readPending);
  const [creation, setCreation] = useState<Creation | null>(readCreation);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>();
  const currentPending = useRef(pending);
  const operation = useRef(false);
  const accountReads = useRef(0);

  function begin() {
    if (operation.current) return false;
    operation.current = true;
    accountReads.current++;
    setBusy(true);
    return true;
  }

  function end() {
    operation.current = false;
    setBusy(false);
  }

  function savePending(tx: WalletPending | null) {
    currentPending.current = tx;
    remember(sessionKey, tx);
    setPending(tx);
  }

  function clearCreation() {
    if (creation?.kind === "proposal") rememberProposal(creation);
    remember(creationKey, null);
    setCreation(null);
  }

  async function connect() {
    if (!window.adena) {
      setMessage({ text: "After installing Adena, reload SlotSwitch and connect your Onyx test account.",
        stage: "error", error: true, installAdena: true, walletSetup: true });
      return;
    }
    if (!begin()) return;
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
      try { sessionStorage.setItem(authorizationKey, "1"); } catch { /* Continue in this page. */ }
      if (selected.chainId !== NETWORK) {
        setMessage({ text: "Select Onyx in Adena to use test GNOT.", stage: "review", walletSetup: true });
      }
    } catch (error) {
      setAccount(undefined);
      setMessage({ text: error instanceof Error ? error.message : "Adena did not connect.", stage: "error", error: true, walletSetup: true });
    } finally {
      end();
    }
  }

  async function switchToOnyx() {
    const provider = window.adena;
    if (!provider?.SwitchNetwork || !account || account.chainId === NETWORK || !begin()) return;
    setMessage(undefined);
    try {
      const reply = await provider.SwitchNetwork(NETWORK);
      if (reply.status !== "success" && reply.type !== "REDUNDANT_CHANGE_REQUEST") {
        const text = reply.type === "UNADDED_NETWORK" ? "Select or add Onyx in Adena’s network settings, then reconnect." :
          reply.type === "SWITCH_NETWORK_REJECTED" ? "Adena is still on the previous network. You can try switching again." :
            reply.message || "Adena could not switch networks.";
        setMessage({ text, stage: "error", error: true, walletSetup: true });
        return;
      }
      const active = await selectedAccount();
      setAccount(active);
      if (active.chainId !== NETWORK) {
        setMessage({ text: "Adena has not reported Onyx yet. Check its network and reconnect.", stage: "error", error: true, walletSetup: true });
      }
    } catch {
      setMessage({ text: "Could not check the selected network in Adena. Unlock it and reconnect.", stage: "error", error: true, walletSetup: true });
    } finally {
      end();
    }
  }

  function applyConfirmation(tx: PendingTx, response: NonNullable<TransactionSearch["result"]>): Confirmed | undefined {
    const id = response.returnID;
    // Pending confirmations created before this metadata was added still recover their link.
    const kind = tx.creation ?? (tx.action === "Clinic draft" ? "clinic" :
      tx.action === "Exchange proposal" ? "proposal" : undefined);
    if (kind) clearCreation();
    if (!response.error && validID(id)) {
      const realm = tx.realm ?? REALM;
      const created: Creation | undefined = kind === "clinic" ? { kind, id, account: tx.account, realm } :
        kind === "proposal" && validID(tx.clinic) ? { kind, id, clinic: tx.clinic, account: tx.account, realm } :
        kind === "transfer" && supportsTransfer(realm) ? { kind, id, account: tx.account, realm } : undefined;
      if (created) {
        if (created.kind === "proposal") rememberProposal(created);
        remember(creationKey, created);
        setCreation(created);
      }
    }
    savePending(null);
    setMessage({ text: response.error || `${tx.action} confirmed in block ${response.ref.height.toLocaleString()}.`,
      stage: response.error ? "failed" : "confirmed", ref: response.ref, error: Boolean(response.error) });
    onConfirmed();
    return response.error ? undefined : response;
  }

  async function resolve(initial: WalletPending, retries: number): Promise<Confirmed | undefined> {
    let tx = initial;
    if (!tx.hash && !tx.candidate && !hasTransactionIntent(tx)) {
      setMessage({ text: unknownSubmission, stage: "unknown" });
      return;
    }
    let unavailable = false;
    for (let attempt = 0; attempt < retries; attempt++) {
      const search = await findResult(tx);
      if (search.result) return applyConfirmation(tx, search.result);
      if (search.mismatch) {
        savePending({ ...tx, hadWalletHash: tx.hadWalletHash || Boolean(tx.hash), hash: undefined, candidate: undefined, hint: undefined,
          hintChecked: undefined, nextHeight: undefined, locatedHeight: undefined });
        setMessage({ text: "That confirmed transaction does not match this wallet request. Check the hash in Adena activity.",
          stage: "unknown", error: true });
        return;
      }
      tx = { ...tx, ...search.progress };
      savePending(tx);
      unavailable = Boolean(search.unavailable);
      if (unavailable) break;
      if (attempt < retries - 1) await new Promise(resolve => setTimeout(resolve, 2200));
    }
    setMessage({ text: unavailable ? "Onyx did not return enough information to confirm this request. Check again when it responds." :
      "No matching confirmation found yet. Check Onyx again or verify the hash from Adena activity.",
      stage: tx.hash ? "unconfirmed" : "unknown" });
  }

  async function refreshPending() {
    const tx = currentPending.current;
    if (!tx || !begin()) return;
    setMessage({ text: "Checking the transaction on Onyx.", stage: "checking" });
    try { await resolve(tx, 1); }
    finally { end(); }
  }

  async function reconcilePending(value: string) {
    const tx = currentPending.current;
    if (!tx || tx.hash || !hasTransactionIntent(tx) || !begin()) return;
    try {
      let candidate: string;
      try { candidate = normalHash(value.trim()); }
      catch {
        setMessage({ text: "Enter a transaction hash from Adena activity.", stage: "unknown", error: true });
        return;
      }
      const checking = tx.candidate === candidate ? tx :
        { ...tx, candidate, nextHeight: undefined, locatedHeight: undefined };
      savePending(checking);
      setMessage({ text: "Checking that hash against the exact wallet request on Onyx.", stage: "checking" });
      await resolve(checking, 1);
    } finally {
      end();
    }
  }

  async function reviewDismissedRequest(confirmedNotApproved: boolean) {
    const tx = currentPending.current;
    if (!confirmedNotApproved || !canReviewDismissedRequest(tx) || !begin()) return;
    setMessage({ text: "Checking for this exact request on Onyx before unlocking.", stage: "checking" });
    try {
      const active = await selectedAccount();
      if (active.address !== tx.account || active.chainId !== NETWORK) {
        setMessage({ text: "Select the original Onyx account in Adena to finish checking this request.", stage: "unknown" });
        return;
      }
      const tip = await readTip();
      const age = Math.floor(Date.now() / 1000) - tip.time;
      if (age > 90 || age < -30 || tip.height < tx.start + 1) {
        setMessage({ text: "Wait for a current Onyx block and check again. This request is still pending.", stage: "unknown" });
        return;
      }
      const scan = await scanDismissedRequest(tx, tip.height);
      if (scan.search?.result) {
        applyConfirmation(scan.pending, scan.search.result);
        return;
      }
      if (!scan.reachedHead || Math.floor(Date.now() / 1000) - tip.time > 90) {
        savePending(scan.pending);
        setMessage({
          text: "Onyx did not finish checking the request. Check again to continue from the last verified block.",
          stage: "unknown",
        });
        return;
      }
      savePending(null);
      setMessage({ text: `No matching request was found in committed Onyx blocks through ${tip.height.toLocaleString()}. Review the latest state before signing again.`,
        stage: "review" });
      onConfirmed();
    } catch {
      setMessage({ text: "Unable to verify this request on Onyx. It is still pending. Check Adena and try again.", stage: "unknown", error: true });
    } finally {
      end();
    }
  }

  async function reviewSetupForRetry() {
    const tx = currentPending.current;
    if (!tx?.calls || !tx.clinic || !tx.realm || !begin()) return;
    try {
      setMessage({ text: "Checking the batch and refreshing the confirmed roster.", stage: "checking" });
      await resolve(tx, 1);
      if (!currentPending.current) return;
      await readRecoverySchedule(tx.clinic, tx.realm);
      savePending(null);
      setMessage({ text: "Review the roster before retrying. The setup sheet skips already confirmed rows.", stage: "review" });
      onConfirmed();
    } catch {
      setMessage({ text: "Onyx could not refresh the roster. Check again before retrying the batch.", stage: "unconfirmed", error: true });
    } finally {
      end();
    }
  }

  const restoreConfirmation = useEffectEvent(() => { void refreshPending(); });
  const restoreAccount = useEffectEvent(async () => {
    if (operation.current) return;
    if (!window.adena) {
      accountReads.current++;
      setAccount(undefined);
      return;
    }
    try {
      if (sessionStorage.getItem(authorizationKey) !== "1") return;
    } catch { return; }
    const request = ++accountReads.current;
    const selected = await selectedAccount().catch(() => undefined);
    if (request === accountReads.current) {
      setAccount(selected);
      if (selected?.chainId === NETWORK) setMessage(previous => previous?.walletSetup ? undefined : previous);
    }
  });
  useEffect(() => {
    const restore = () => { void restoreAccount(); };
    const changeAccount = () => {
      if (operation.current) return;
      setAccount(undefined);
      void restoreAccount();
    };
    restoreConfirmation();
    window.addEventListener("focus", restore);
    window.addEventListener("load", restore);
    window.addEventListener("ADENA_CHANGED_ACCOUNT", changeAccount);
    window.addEventListener("ADENA_CHANGED_NETWORK", changeAccount);
    return () => {
      accountReads.current++;
      window.removeEventListener("focus", restore);
      window.removeEventListener("load", restore);
      window.removeEventListener("ADENA_CHANGED_ACCOUNT", changeAccount);
      window.removeEventListener("ADENA_CHANGED_NETWORK", changeAccount);
    };
  }, []);
  useEffect(() => {
    if (!busy) void restoreAccount();
  }, [busy]);
  useEffect(() => {
    if (!watchSetup) return;
    let active = true;
    let timer: number;
    async function refreshSetupAccount() {
      // Some Adena popup-driven changes do not send a page event.
      if (document.visibilityState === "visible") await restoreAccount();
      if (active) timer = window.setTimeout(refreshSetupAccount, 4000);
    }
    timer = window.setTimeout(refreshSetupAccount, 4000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [watchSetup]);

  async function submit(calls: IntendedCall[], action: string, clinic: number | undefined, realm: string, batch = false) {
    const previousPending = currentPending.current;
    if (previousPending || !account || !begin()) return;
    setMessage(undefined);
    try {
      if (!isSlotSwitchRealm(realm)) throw new ChainError("Unknown SlotSwitch realm.");
      const active = await selectedAccount();
      setAccount(active);
      if (active.chainId !== NETWORK) throw new ChainError("Switch Adena to Onyx before signing.");
      if (active.address !== account.address) throw new ChainError("Your wallet changed. Review the action and try again.");
      const tip = await readTip();
      const first = calls[0];
      const intent: PendingTx = { start: tip.height + 1, account: active.address, action, clinic, realm,
        ...(batch ? { calls } : { ...first,
          creation: first.method === "Create" ? "clinic" : first.method === "Propose" || first.method === "ProposeCycle" ? "proposal" :
            first.method === "ProposeTransfer" && supportsTransfer(realm) ? "transfer" : undefined }) };
      const provider = wallet();
      // Keep the intent through a reload or a lost wallet response, without
      // treating any request as a confirmed submission until Onyx proves it.
      savePending(intent);
      setMessage({ text: `Review ${action.toLowerCase()} in Adena. Close its result screen after submitting.`, stage: "review" });
      const reply = await waitForSubmission(provider.DoContract({
        messages: calls.map(({ method, args }) => ({ type: "/vm.m_call",
          value: { caller: active.address, send: "", pkg_path: realm, func: method, args } })),
        networkInfo: { chainId: NETWORK, rpcUrl: RPC },
      }));
      if (!reply.data?.hash) {
        if (reply.status !== "success" && refusedByWallet(reply.type)) {
          savePending(null);
          setMessage({ text: "Adena declined the request. You can try again.", stage: "refused", error: true });
        } else if (reply.status !== "success" && refusedBeforeSigning(reply.type)) {
          savePending(null);
          setMessage({ text: reply.message || "Adena could not prepare the request.", stage: "error", error: true });
        } else {
          setMessage({ text: "Checking Onyx for the exact request Adena did not confirm.", stage: "checking" });
          return await resolve(intent, 2);
        }
        return;
      }
      const height = Number(reply.data.height);
      const acknowledged: WalletPending = { ...intent, hadWalletHash: true };
      savePending(acknowledged);
      const tx = { ...acknowledged, hash: normalHash(reply.data.hash), hint: validID(height) ? height : undefined };
      savePending(tx);
      setMessage({ text: reply.status === "success" ? "Transaction submitted. Waiting for Onyx confirmation." :
        "Adena returned an error. Checking whether Onyx committed this transaction.", stage: "checking" });
      return await resolve(tx, 6);
    } catch (error) {
      const pendingTx = currentPending.current;
      if (pendingTx && !pendingTx.hash && hasTransactionIntent(pendingTx)) {
        setMessage({ text: "Checking Onyx for the exact request Adena did not confirm.", stage: "checking" });
        return await resolve(pendingTx, 2);
      }
      setMessage(pendingTx?.hash ? { text: "Onyx could not confirm this transaction yet. Try checking again.", stage: "unconfirmed" } :
        pendingTx ? { text: unknownSubmission, stage: "unknown" } :
          { text: error instanceof Error ? error.message : "The wallet could not prepare the transaction.", stage: "error", error: true });
      return undefined;
    } finally {
      end();
    }
  }

  function send(method: string, args: (string | number | boolean)[], action: string, clinic?: number, realm = defaultRealm) {
    return submit([{ method, args: args.map(String) }], action, clinic, realm);
  }

  async function sendBatch(calls: readonly SetupCall[], action: string, clinic: number, realm = defaultRealm) {
    const intended = calls.map(({ method, args }) => ({ method, args: args.map(String) }));
    if (!isSetupBatch(intended, clinic, realm)) {
      if (!operation.current) setMessage({ text: "Review one clinic’s enrollment or appointment batch before signing.", stage: "error", error: true });
      return;
    }
    return submit(intended, action, clinic, realm, true);
  }

  const confirmedCreation = !pending && creation && (creation.realm ?? REALM) === defaultRealm &&
    (!account || account.address === creation.account) ? creation : null;
  const pendingState: PendingState | undefined = !pending ? undefined :
    busy && message?.stage !== "review" ? "checking" : pending.hash ? "unconfirmed" : "unknown";
  return { account, busy, pending, pendingState, creation: confirmedCreation, clearCreation, message, connect, switchToOnyx, send, sendBatch, refreshPending, reconcilePending, reviewSetupForRetry,
    canReviewDismissedRequest: canReviewDismissedRequest(pending), reviewDismissedRequest,
    ready: account?.chainId === NETWORK && !busy && !pending };
}

export type Wallet = ReturnType<typeof useWallet>;
