export const NETWORK = "onyx-1";
export const addressPattern = /^g1[02-9ac-hj-np-z]{38}$/;
const ONYX_RPC = "https://rpc.onyx.testnets.gno.land";
const ONYX_READ_ALTERNATE = "https://rpc.latest.testnets.gno.land";
export const RPC = import.meta.env?.VITE_ONYX_RPC || ONYX_RPC;
export const REALM = "gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/slotswitch";
export const TRANSFER_REALM = `${REALM}/v2`;
export const RELEASE_REALM = `${REALM}/v3`;
export const RECOVERY_REALM = `${REALM}/v4`;
export const CONSENT_REALM = `${REALM}/v5`;
export type RealmVersion = 1 | 2 | 3 | 4 | 5;
const realmPaths = { 1: REALM, 2: TRANSFER_REALM, 3: RELEASE_REALM, 4: RECOVERY_REALM, 5: CONSENT_REALM } as const;
export const realmForVersion = (version: RealmVersion) => realmPaths[version];
export const versionForRealm = (realm: string): RealmVersion | undefined =>
  realm === REALM ? 1 : realm === TRANSFER_REALM ? 2 : realm === RELEASE_REALM ? 3 :
    realm === RECOVERY_REALM ? 4 : realm === CONSENT_REALM ? 5 : undefined;
export const isSlotSwitchRealm = (realm: string) => versionForRealm(realm) !== undefined;
export const hasRecoveryWorkspace = (realm: string) => realm === RECOVERY_REALM || realm === CONSENT_REALM;
export const hasBookingCalendars = (realm: string) => realm === RELEASE_REALM || hasRecoveryWorkspace(realm);
export const hasBookingConfirmation = (realm: string) => realm === CONSENT_REALM;
export const PACKAGE_STATUS = `https://gpas.onyx.testnets.gno.land/?path=${REALM}`;
export const GNOWEB = `https://onyx.testnets.gno.land/${REALM.slice("gno.land/".length)}`;

interface TypedValue {
  T?: { "@type"?: string; value?: string };
  N?: string;
  V?: {
    "@type"?: string;
    value?: string;
    Fields?: TypedValue[];
    List?: TypedValue[];
    Base?: { List?: TypedValue[] };
    Offset?: string;
    Length?: string;
  };
}

type Decoded = null | string | number | boolean | Decoded[];

export type Reservation = {
  id: number; issuer: string; holder: string; alias: string; start: number; revision: number; active: boolean;
};
export type RosterReservation = Reservation & { holderConfirmed?: boolean };
export type Clinic = {
  id: number; issuers: string[]; accepted: boolean; revision: number;
  start: number; end: number; cutoff: number; teams: { address: string; alias: string }[];
};
export type Move = { holder: string; gives: Reservation; receives: Reservation; approved: boolean };
export type Proposal = { clinic: number; id: number; state: string; expiry: number; moves: Move[] };
export type Receipt = {
  clinic: number; proposal: number; height: number; time: number; before: Reservation[]; after: Reservation[];
};
export type RecoveryConflict = { fromId: number; fromRevision: number; toId: number; toRevision: number };
export type RecoverySchedule = { clinic: Clinic; roster: Reservation[]; chainTime: number; conflicts: RecoveryConflict[] };

export function decodeValue(value: TypedValue): Decoded {
  const body = value.V;
  switch (body?.["@type"]) {
    case "/gno.StringValue":
      return body.value ?? "";
    case "/gno.StructValue":
      return (body.Fields ?? []).map(decodeValue);
    case "/gno.ArrayValue":
      return (body.List ?? []).map(decodeValue);
    case "/gno.SliceValue": {
      const offset = Number(body.Offset ?? 0);
      const length = Number(body.Length ?? 0);
      return (body.Base?.List ?? []).slice(offset, offset + length).map(decodeValue);
    }
  }
  if (value.N) {
    const bytes = Uint8Array.from(atob(value.N), (letter) => letter.charCodeAt(0));
    if (value.T?.value === "4") return bytes[0] === 1;
    if (bytes.length !== 8) throw new Error("Invalid Gno integer.");
    const integer = Number(new DataView(bytes.buffer).getBigInt64(0, true));
    if (!Number.isSafeInteger(integer)) throw new Error("Gno integer outside the supported range.");
    return integer;
  }
  if (value.T?.value === "4") return false;
  if (value.T?.value === "32" || value.T?.value === "1024") return 0;
  if (!body && value.T?.["@type"] === "/gno.PrimitiveType" && value.T.value === "16") return "";
  return null;
}

export function decodeResponse(payload: { results: TypedValue[] } | TypedValue[]): Decoded {
  const items = Array.isArray(payload) ? payload : payload.results;
  if (!Array.isArray(items) || items.length !== 1) throw new Error("Unexpected Onyx response.");
  return decodeValue(items[0]);
}

const list = (value: Decoded) => value === null ? [] : array(value);
function array(value: Decoded) {
  if (!Array.isArray(value)) throw new Error("Expected Gno record.");
  return value;
}
function number(value: Decoded) {
  if (typeof value !== "number") throw new Error("Expected Gno number.");
  return value;
}
function string(value: Decoded) {
  if (typeof value !== "string") throw new Error("Expected Gno string.");
  return value;
}
function boolean(value: Decoded) {
  if (typeof value !== "boolean") throw new Error("Expected Gno boolean.");
  return value;
}

export function parseReservation(value: Decoded): Reservation {
  const [id, issuer, holder, alias, start, revision, active] = array(value);
  return {
    id: number(id), issuer: string(issuer), holder: string(holder), alias: string(alias),
    start: number(start), revision: number(revision), active: boolean(active),
  };
}

export function parseClinic(value: Decoded): Clinic {
  const [id, issuers, accepted, revision, start, end, cutoff, teams] = array(value);
  return {
    id: number(id), issuers: list(issuers).map(string), accepted: boolean(accepted), revision: number(revision),
    start: number(start), end: number(end), cutoff: number(cutoff), teams: list(teams).map((team) => {
      const [address, alias] = array(team);
      return { address: string(address), alias: string(alias) };
    }),
  };
}

export function parseProposal(value: Decoded): Proposal {
  const [clinic, id, state, expiry, moves] = array(value);
  return {
    clinic: number(clinic), id: number(id), state: string(state), expiry: number(expiry),
    moves: list(moves).map((move) => {
      const [holder, gives, receives, approved] = array(move);
      return { holder: string(holder), gives: parseReservation(gives), receives: parseReservation(receives), approved: boolean(approved) };
    }),
  };
}

export function parseReceipt(value: Decoded): Receipt {
  const [clinic, proposal, height, time, before, after] = array(value);
  return { clinic: number(clinic), proposal: number(proposal), height: number(height), time: number(time),
    before: list(before).map(parseReservation), after: list(after).map(parseReservation) };
}

export const asHex = (bytes: Uint8Array) =>
  Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
const bytesFromBase64 = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));

export function normalHash(hash: string) {
  const plain = hash.replace(/^0x/i, "");
  if (/^[\da-f]{64}$/i.test(plain)) return plain.toUpperCase();
  const bytes = bytesFromBase64(hash);
  if (bytes.length !== 32) throw new Error("The wallet returned an invalid transaction hash.");
  return asHex(bytes).toUpperCase();
}

export class ChainError extends Error {}

class TransientReadError extends ChainError {}
type RpcReadMethod = "abci_query" | "status" | "tx" | "block" | "block_results";
type RpcStatus = {
  sync_info: { latest_block_height: string; latest_block_time: string; catching_up?: boolean };
  node_info: { network: string };
};
const RETRYABLE_READ_STATUS = new Set([408, 429, 500, 502, 503, 504]);
let observedHeight = 0;

async function requestRead<T>(url: string, signal: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { signal, cache: "no-store" });
  } catch {
    throw new TransientReadError(signal.aborted ? "Onyx did not respond in time." : "Onyx could not be reached.");
  }
  if (RETRYABLE_READ_STATUS.has(response.status)) {
    throw new TransientReadError(`Onyx RPC returned HTTP ${response.status}.`);
  }
  if (!response.ok) throw new ChainError(`Onyx RPC returned HTTP ${response.status}.`);
  const reply = await response.json().catch((error: unknown) => {
    if (signal.aborted || error instanceof TypeError) {
      throw new TransientReadError("Onyx interrupted the response.");
    }
    throw error;
  });
  if (reply.error || !reply.result) throw new ChainError(reply.error?.message || "Onyx returned an empty response.");
  return reply.result;
}

export async function rpc<T>(method: RpcReadMethod, params: Record<string, string | number> = {}): Promise<T> {
  const query = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]));
  const path = `/${method}${query.size ? `?${query}` : ""}`;
  try {
    return await requestRead<T>(RPC + path, AbortSignal.timeout(6000));
  } catch (error) {
    if (!(error instanceof TransientReadError)) throw error;
  }

  await new Promise(resolve => setTimeout(resolve, 300));
  try {
    return await requestRead<T>(RPC + path, AbortSignal.timeout(RPC === ONYX_RPC ? 2500 : 5500));
  } catch (error) {
    if (!(error instanceof TransientReadError) || RPC !== ONYX_RPC) throw error;
    // The official alias can move to another testnet. Check its tip before
    // consuming its response. Signing continues to use the configured RPC.
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(4700)]);
    try {
      const verifiedStatus = requestRead<RpcStatus>(ONYX_READ_ALTERNATE + "/status", signal).then(status => {
        const tip = parseTip(status);
        const age = Math.floor(Date.now() / 1000) - tip.time;
        if (status.sync_info.catching_up !== false || tip.height < observedHeight || age > 90 || age < -30) {
          throw new ChainError("The alternate Onyx node is not current.");
        }
        return status;
      });
      if (method === "status") return await verifiedStatus as T;
      const [, value] = await Promise.all([verifiedStatus, requestRead<T>(ONYX_READ_ALTERNATE + path, signal)]);
      return value;
    } catch {
      controller.abort();
      throw error;
    }
  }
}

type QueryResponse = { response: { ResponseBase: { Data?: string; Error?: { "@type"?: string }; Log?: string } } };

export async function readOnyxBalance(address: string): Promise<string> {
  if (!addressPattern.test(address)) throw new ChainError("Enter a valid Onyx address.");
  const { response } = await rpc<QueryResponse>("abci_query", { path: `"bank/balances/${address}"` });
  const reply = response?.ResponseBase;
  if (!reply || reply.Error != null) throw new ChainError("Onyx could not read this balance.");
  if (typeof reply.Data !== "string" || !reply.Data) throw new ChainError("Onyx returned no balance data.");

  let coins: unknown;
  try {
    coins = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytesFromBase64(reply.Data)));
  } catch {
    throw new ChainError("Onyx returned invalid balance data.");
  }
  if (typeof coins !== "string") throw new ChainError("Onyx returned invalid balance data.");
  if (!coins) return "0";

  // Amino encodes a coin set as a comma-separated string, with amounts in
  // int64 range. Keep the native amount as a string to avoid rounding.
  const denoms = new Set<string>();
  let balance = "0";
  for (const coin of coins.split(",")) {
    const match = /^([1-9][0-9]{0,18})([a-z/][a-z0-9_.:/-]{2,})$/.exec(coin);
    if (!match) throw new ChainError("Onyx returned invalid balance data.");
    const [, amount, denom] = match;
    if (denoms.has(denom) || (amount.length === 19 && amount > "9223372036854775807")) {
      throw new ChainError("Onyx returned invalid balance data.");
    }
    denoms.add(denom);
    if (denom === "ugnot") balance = amount;
  }
  return balance;
}

export async function evaluate(expression: string, realm = REALM, height?: number) {
  const data = "0x" + asHex(new TextEncoder().encode(`${realm}.${expression}`));
  const params = { path: '"vm/qeval_json"', data, ...(height === undefined ? {} : { height }) };
  const { response } = await rpc<QueryResponse>("abci_query", params);
  const reply = response.ResponseBase;
  if (reply.Error?.["@type"] === "/vm.InvalidPkgPathError") throw new ChainError("The Onyx realm is awaiting activation.");
  if (reply.Error || !reply.Data) {
    const reason = /unknown clinic|settled proposal required/.exec(reply.Log ?? "")?.[0];
    throw new ChainError(reason === "unknown clinic" ? "This clinic does not exist on Onyx." :
      reason ? "A receipt appears after settlement." : "Onyx could not read the requested state.");
  }
  return decodeResponse(JSON.parse(new TextDecoder().decode(bytesFromBase64(reply.Data))));
}

export const readClinic = async (id: number, realm = REALM) => parseClinic(await evaluate(`Clinic(${id})`, realm));
export const readRoster = async (id: number, realm = REALM, height?: number) =>
  list(await evaluate(`Roster(${id})`, realm, height)).map(parseReservation);
export async function readRosterWithConfirmations(clinic: number, realm: string): Promise<RosterReservation[]> {
  if (!hasBookingConfirmation(realm) || !Number.isSafeInteger(clinic) || clinic < 1) {
    throw new ChainError("Invalid clinic for appointment confirmation.");
  }
  // Roster is bounded to 32 active appointments by the realm. Its rows and
  // their exact confirmation flags are read from one committed VM state.
  const view = "struct{Roster []ReservationView; Confirmed []bool}";
  const [rows, flags] = array(await evaluate(`func() ${view} {
    rows := Roster(${clinic}); confirmed := make([]bool, len(rows));
    for i, row := range rows { if row.Active && row.Holder != "" { confirmed[i] = BookingConfirmed(${clinic},row.ID,row.Revision) } };
    return ${view}{rows,confirmed}
  }()`, realm));
  const roster = list(rows).map(parseReservation);
  const confirmations = list(flags).map(boolean);
  if (confirmations.length !== roster.length || roster.length > 32) throw new ChainError("Onyx returned an invalid roster confirmation view.");
  return roster.map((booking, index) => booking.active && booking.holder
    ? { ...booking, holderConfirmed: confirmations[index] } : booking);
}
export async function readBookingConfirmed(clinic: number, booking: Reservation, realm: string) {
  if (!hasBookingConfirmation(realm)) throw new ChainError("This clinic does not support team confirmation.");
  if ([clinic, booking.id, booking.revision].some(value => !Number.isSafeInteger(value) || value < 1)) {
    throw new ChainError("Invalid appointment reference.");
  }
  const result = await evaluate(`BookingConfirmed(${clinic},${booking.id},${booking.revision})`, realm);
  if (typeof result !== "boolean") throw new ChainError("Onyx returned an invalid appointment confirmation.");
  return result;
}
function parseRecoverySchedule(id: number, snapshot: Decoded): RecoverySchedule {
  const [clinicValue, rosterValue, timeValue, conflictsValue] = array(snapshot);
  const clinic = parseClinic(clinicValue);
  const roster = list(rosterValue).map(parseReservation);
  const chainTime = number(timeValue);
  if (clinic.id !== id || chainTime <= 0) throw new ChainError("Onyx returned an unexpected recovery calendar.");
  const bySlot = new Map(roster.map(slot => [slot.id, slot]));
  const conflicts = list(conflictsValue).map(value => {
    const values = array(value);
    if (values.length !== 4) throw new ChainError("Onyx returned an incomplete calendar check.");
    const [fromId, fromRevision, toId, toRevision] = values.map(number);
    const source = bySlot.get(fromId);
    const destination = bySlot.get(toId);
    if (!source?.active || !destination?.active || fromId === toId ||
        source.revision !== fromRevision || destination.revision !== toRevision) {
      throw new ChainError("A calendar check did not match its confirmed appointment.");
    }
    return { fromId, fromRevision, toId, toRevision };
  });
  return { clinic, roster, chainTime, conflicts };
}
export async function readRecoverySchedule(id: number, realm = RECOVERY_REALM): Promise<RecoverySchedule> {
  return parseRecoverySchedule(id, await evaluate(`RecoverySchedule(${id})`, realm));
}

export async function readRecoveryView(clinic: number, realm: string, ids: readonly number[]) {
  if (!Number.isSafeInteger(clinic) || clinic < 1 || !ids.length || ids.length > 12 || new Set(ids).size !== ids.length ||
    ids.some(id => !Number.isSafeInteger(id) || id < 1)) throw new ChainError("Invalid recovery references.");
  const selected = ids.map(id => `Proposal(${clinic},${id})`).join(",");
  // A single VM query evaluates every read against the same state. Onyx's
  // qeval endpoint does not guarantee the caller's requested historical height.
  const [calendar, exchanges] = array(await evaluate(
    `struct{Schedule RecoveryScheduleView; Exchanges []ProposalView}{RecoverySchedule(${clinic}), []ProposalView{${selected}}}`, realm));
  const { roster, chainTime } = parseRecoverySchedule(clinic, calendar);
  const proposals = list(exchanges).map(parseProposal);
  if (proposals.length !== ids.length || proposals.some((proposal, index) => proposal.clinic !== clinic || proposal.id !== ids[index])) {
    throw new ChainError("Onyx returned an unexpected recovery proposal.");
  }
  return { roster, proposals, chainTime };
}
export const readProposal = async (clinic: number, id: number, realm = REALM, height?: number) =>
  parseProposal(await evaluate(`Proposal(${clinic},${id})`, realm, height));
export const readReceipt = async (clinic: number, id: number, realm = REALM) => parseReceipt(await evaluate(`Receipt(${clinic},${id})`, realm));

export interface Tip { height: number; time: number }
function parseTip({ sync_info, node_info }: RpcStatus): Tip {
  if (node_info.network !== NETWORK) throw new ChainError("The selected RPC is on another network.");
  if (sync_info.catching_up) throw new ChainError("The Onyx node is catching up.");
  const height = Number(sync_info.latest_block_height);
  const time = Math.floor(Date.parse(sync_info.latest_block_time) / 1000);
  if (!Number.isSafeInteger(height) || height < 0 || !Number.isSafeInteger(time)) {
    throw new ChainError("Onyx did not return a valid chain tip.");
  }
  return { height, time };
}

export async function readTip(): Promise<Tip> {
  const tip = parseTip(await rpc<RpcStatus>("status"));
  observedHeight = Math.max(observedHeight, tip.height);
  return tip;
}

export interface TxRef { height: number; hash: string }
export type IntendedCall = { method: string; args: string[] };
export interface PendingTx {
  hash?: string;
  candidate?: string;
  start: number;
  hint?: number;
  hintChecked?: boolean;
  nextHeight?: number;
  locatedHeight?: number;
  account: string;
  action: string;
  clinic?: number;
  realm?: string;
  method?: string;
  args?: string[];
  calls?: IntendedCall[];
  creation?: "clinic" | "proposal" | "transfer";
}

export function hasTransactionIntent(pending: PendingTx) {
  return Boolean(pending.realm && (pending.calls?.length || (pending.method && pending.args)));
}

export const blockLink = (height: number) => `${RPC}/block?height=${height}`;
export const resultLink = (height: number) => `${RPC}/block_results?height=${height}`;
export const txLink = (hash: string) => `${RPC}/tx?hash=0x${normalHash(hash)}`;

type Delivery = { ResponseBase: { Error?: unknown; Log?: string; Data?: string } };
type Result = { ref: TxRef; error?: string; returnID?: number };
type Search = {
  progress: Pick<PendingTx, "hintChecked" | "nextHeight" | "locatedHeight">;
  result?: Result;
  mismatch?: boolean;
  unavailable?: boolean;
};
const blocksPerCheck = 6;

async function hashTx(bytes: Uint8Array<ArrayBuffer>) {
  return asHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).toUpperCase();
}

function interpret(ref: TxRef, delivery: Delivery) {
  const { Error, Log, Data } = delivery.ResponseBase;
  let output = "";
  try { output = Data ? atob(Data) : ""; } catch { /* Keep the confirmed outcome even when output is unreadable. */ }
  const id = /\((\d+) int\)/.exec(output)?.[1];
  return { ref, error: Error ? transactionError(Log ?? "") : undefined, returnID: id ? Number(id) : undefined };
}

function lengthPrefix(length: number) {
  const bytes: number[] = [];
  while (length >= 128) {
    bytes.push(length % 128 + 128);
    length = Math.floor(length / 128);
  }
  return [...bytes, length];
}

function wireField(index: number, value: string | Uint8Array): Uint8Array {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const header = [index * 8 + 2, ...lengthPrefix(bytes.length)];
  const field = new Uint8Array(header.length + bytes.length);
  field.set(header);
  field.set(bytes, header.length);
  return field;
}

function joinFields(fields: Uint8Array[]) {
  const joined = new Uint8Array(fields.reduce((size, field) => size + field.length, 0));
  let offset = 0;
  for (const field of fields) {
    joined.set(field, offset);
    offset += field.length;
  }
  return joined;
}

function readLengthField(bytes: Uint8Array, offset: number, field: number) {
  if (bytes[offset] !== field * 8 + 2) return;
  let length = 0;
  let scale = 1;
  for (let index = offset + 1; index < bytes.length && scale <= bytes.length; index++) {
    const part = bytes[index];
    length += (part & 127) * scale;
    if (part < 128) {
      const start = index + 1;
      const end = start + length;
      if (end <= bytes.length) return { start, end };
      return;
    }
    scale *= 128;
  }
}

// Check the ordered Amino messages in a committed transaction. The wallet
// can edit a storage ceiling, while the caller, arguments and zero send stay fixed.
function matchesIntent(raw: Uint8Array, pending: PendingTx, height: number) {
  const calls = pending.calls ?? (pending.method && pending.args ? [{ method: pending.method, args: pending.args }] : []);
  if (!calls.length || !pending.realm || height < pending.start) return false;
  let offset = 0;
  for (const { method, args } of calls) {
    const message = readLengthField(raw, offset, 1);
    const typeName = message && readLengthField(raw, message.start, 1);
    const body = typeName && readLengthField(raw, typeName.end, 2);
    const caller = body && readLengthField(raw, body.start, 1);
    if (!message || !caller) return false;
    const cap = readLengthField(raw, caller.end, 3);
    const capBytes = cap ? raw.subarray(cap.start, cap.end) : undefined;
    if (capBytes && !/^(?:0|[1-9]\d*)ugnot$/.test(new TextDecoder().decode(capBytes))) return false;
    const call = joinFields([wireField(1, pending.account), ...(capBytes ? [wireField(3, capBytes)] : []),
      wireField(4, pending.realm), wireField(5, method), ...args.map(arg => wireField(6, arg))]);
    const expected = wireField(1, joinFields([wireField(1, "/vm.m_call"), wireField(2, call)]));
    if (message.end !== offset + expected.length || !expected.every((byte, index) => raw[offset + index] === byte)) return false;
    offset = message.end;
  }
  if (offset >= raw.length) return false;
  // Only fee, signatures and memo may follow the message list.
  while (offset < raw.length) {
    const tag = raw[offset];
    if (tag !== 18 && tag !== 26 && tag !== 34) return false;
    const field = readLengthField(raw, offset, tag >> 3);
    if (!field) return false;
    offset = field.end;
  }
  return true;
}

export async function findResult(pending: PendingTx): Promise<Search> {
  const progress: Search["progress"] = {
    hintChecked: pending.hintChecked, nextHeight: pending.nextHeight, locatedHeight: pending.locatedHeight,
  };
  const hash = pending.hash ?? pending.candidate ?? "";
  const hasIntent = hasTransactionIntent(pending);
  if (!hash && !hasIntent) return { progress };

  function useResult(height: number, bytes: Uint8Array, delivery: Delivery, foundHash = hash): Search {
    if ((!pending.hash || hasIntent) && !matchesIntent(bytes, pending, height)) return { progress, mismatch: true };
    return { progress, result: interpret({ height, hash: foundHash }, delivery) };
  }

  // An indexed hash can confirm independently of the status endpoint.
  if (hash) {
    try {
      const indexed = await rpc<{ height: string; tx: string; tx_result: Delivery }>("tx", { hash: "0x" + hash });
      const height = Number(indexed.height);
      const bytes = bytesFromBase64(indexed.tx);
      if (Number.isSafeInteger(height) && height > 0 && await hashTx(bytes) === hash) {
        return useResult(height, bytes, indexed.tx_result);
      }
    } catch { /* Use the authenticated hash in committed block data if indexing is unavailable. */ }
  }

  async function inspectBlock(height: number) {
    const { block } = await rpc<{
      block: { header?: { chain_id: string; height: string }; data: { txs?: string[] } };
    }>("block", { height });
    if (block.header && (block.header.chain_id !== NETWORK || Number(block.header.height) !== height)) {
      throw new ChainError("Onyx returned a different block.");
    }
    const bytes = (block.data.txs ?? []).map(bytesFromBase64);
    const index = hash ? (await Promise.all(bytes.map(hashTx))).indexOf(hash) :
      bytes.findIndex(raw => matchesIntent(raw, pending, height));
    if (index < 0) return;
    progress.locatedHeight = height;
    const { results } = await rpc<{ results: { deliver_tx: Delivery[] } }>("block_results", { height });
    return useResult(height, bytes[index], results.deliver_tx[index], hash || await hashTx(bytes[index]));
  }

  const hinted = pending.locatedHeight ?? (!pending.hintChecked ? pending.hint : undefined);
  if (hinted !== undefined) {
    try {
      const outcome = await inspectBlock(hinted);
      if (outcome) return outcome;
      // A block with a proven matching hash must be checked again if its
      // delivery was unavailable. Do not move the cursor past it.
      if (pending.locatedHeight !== undefined) return { progress, unavailable: true };
      progress.hintChecked = true;
    } catch {
      if (progress.locatedHeight !== undefined) return { progress, unavailable: true };
    }
  }

  try {
    const tip = await readTip();
    const first = Math.max(pending.nextHeight ?? pending.start, 1);
    const last = Math.min(tip.height, first + blocksPerCheck - 1);
    for (let height = first; height <= last; height++) {
      if (height !== pending.hint || !progress.hintChecked) {
        const outcome = await inspectBlock(height);
        if (outcome) return outcome;
      }
      progress.nextHeight = height + 1;
    }
    return { progress };
  } catch {
    return { progress, unavailable: true };
  }
}

function transactionError(raw: string) {
  const reasons: [RegExp, string][] = [
    [/all transfer participants must approve/i, "Every affected holder and issuing desk must approve before the transfer can settle."],
    [/both holders and both issuers must approve/i, "Both teams and both issuing desks must approve before the transfer can settle."],
    [/all holders must approve/i, "Every team must approve this proposal before it can settle."],
    [/every other holder must approve/i, "Another team’s approval is still missing. Review the current proposal before settling."],
    [/only the final unapproved holder may approve and settle/i, "The approvals changed. Review the current proposal before settling."],
    [/draft changed/i, "The clinic draft changed. Review the latest version and try again."],
    [/slot changed|proposal is stale|appointment changed since preview|transfer is stale/i, "A booking changed. Review the current roster before creating a fresh proposal."],
    [/expired|invalid (transfer )?expiry/i, "The approval deadline passed or is outside the clinic window."],
    [/not enough deposit to cover the storage usage/i, "Adena’s storage limit was too low. Review the required storage deposit before trying again."],
    [/insufficient|deposit/i, "This wallet needs more Onyx faucet funds for fees and storage."],
    [/transfer is (?:cancelled|canceled)/i, "An issuing desk canceled the transfer before this transaction settled."],
    [/proposal is (?:cancelled|canceled)|transfer is withdrawn/i, "The proposal closed before this transaction settled."],
    [/(?:proposal|transfer) is blocked|holder has overlapping appointment/i, "A holder has an overlapping appointment. Review the current bookings."],
    [/withdraw or complete an open transfer/i, "Withdraw or finish the current transfer before proposing another."],
    [/open proposal/i, "Withdraw or finish your current proposal before creating another."],
    [/duplicate|already in use/i, "That member or alias is already registered."],
    [/invalid slot|conflicts/i, "That time or team conflicts with the current schedule."],
  ];
  return reasons.find(([pattern]) => pattern.test(raw))?.[1] || "Onyx rejected the committed transaction. Refresh the confirmed state before retrying.";
}

export const shortAddress = (value: string) => value ? `${value.slice(0, 7)}…${value.slice(-4)}` : "—";
export const localTime = (seconds: number) =>
  new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(seconds * 1000);
export const deadlineTime = (seconds: number) =>
  new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(seconds * 1000) + " WAT";
