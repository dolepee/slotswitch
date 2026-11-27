export const NETWORK = "onyx-1";
export const RPC = import.meta.env?.VITE_ONYX_RPC || "https://rpc.onyx.testnets.gno.land";
export const REALM = "gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/slotswitch";
export const TRANSFER_REALM = `${REALM}/v2`;
export const PACKAGE_STATUS = `https://gpas.onyx.testnets.gno.land/?path=${REALM}`;
export const GNOWEB = `https://onyx.testnets.gno.land/${REALM.slice("gno.land/".length)}`;

interface TypedValue {
  T?: { value?: string };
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
export type Clinic = {
  id: number; issuers: string[]; accepted: boolean; revision: number;
  start: number; end: number; cutoff: number; teams: { address: string; alias: string }[];
};
export type Move = { holder: string; gives: Reservation; receives: Reservation; approved: boolean };
export type Proposal = { clinic: number; id: number; state: string; expiry: number; moves: Move[] };
export type Receipt = {
  clinic: number; proposal: number; height: number; time: number; before: Reservation[]; after: Reservation[];
};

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

export async function rpc<T>(method: string, params: Record<string, string | number> = {}): Promise<T> {
  const query = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]));
  const response = await fetch(`${RPC}/${method}${query.size ? `?${query}` : ""}`, {
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new ChainError(`Onyx RPC returned HTTP ${response.status}.`);
  const reply = await response.json();
  if (reply.error || !reply.result) throw new ChainError(reply.error?.message || "Onyx returned an empty response.");
  return reply.result;
}

type QueryResponse = { response: { ResponseBase: { Data?: string; Error?: { "@type"?: string }; Log?: string } } };
export async function evaluate(expression: string, realm = REALM) {
  const data = "0x" + asHex(new TextEncoder().encode(`${realm}.${expression}`));
  const { response } = await rpc<QueryResponse>("abci_query", { path: '"vm/qeval_json"', data });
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
export const readRoster = async (id: number, realm = REALM) => list(await evaluate(`Roster(${id})`, realm)).map(parseReservation);
export const readProposal = async (clinic: number, id: number, realm = REALM) => parseProposal(await evaluate(`Proposal(${clinic},${id})`, realm));
export const readReceipt = async (clinic: number, id: number, realm = REALM) => parseReceipt(await evaluate(`Receipt(${clinic},${id})`, realm));

export interface Tip { height: number; time: number }
export async function readTip(): Promise<Tip> {
  const { sync_info, node_info } = await rpc<{
    sync_info: { latest_block_height: string; latest_block_time: string };
    node_info: { network: string };
  }>("status");
  if (node_info.network !== NETWORK) throw new ChainError("The selected RPC is on another network.");
  return { height: Number(sync_info.latest_block_height), time: Math.floor(Date.parse(sync_info.latest_block_time) / 1000) };
}

export interface TxRef { height: number; hash: string }
export interface PendingTx {
  hash: string;
  start: number;
  hint?: number;
  account: string;
  action: string;
  clinic?: number;
  realm?: string;
  creation?: "clinic" | "proposal" | "transfer";
}
export const blockLink = (height: number) => `${RPC}/block?height=${height}`;
export const resultLink = (height: number) => `${RPC}/block_results?height=${height}`;

type Delivery = { ResponseBase: { Error?: unknown; Log?: string; Data?: string } };
async function hashTx(encoded: string) {
  return asHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytesFromBase64(encoded).buffer))).toUpperCase();
}

function interpret(ref: TxRef, delivery: Delivery) {
  const { Error, Log, Data } = delivery.ResponseBase;
  const output = Data ? atob(Data) : "";
  const id = /\((\d+) int\)/.exec(output)?.[1];
  return { ref, error: Error ? walletError(Log ?? "") : undefined, returnID: id ? Number(id) : undefined };
}

export async function findResult(pending: PendingTx): Promise<{ ref: TxRef; error?: string; returnID?: number } | null> {
  const [tip, indexed] = await Promise.all([
    readTip(),
    rpc<{ height: string; tx: string; tx_result: Delivery }>("tx", { hash: "0x" + pending.hash }).catch(() => null),
  ]);
  if (indexed && await hashTx(indexed.tx) === pending.hash) {
    return interpret({ height: Number(indexed.height), hash: pending.hash }, indexed.tx_result);
  }
  const from = Math.max(pending.start, tip.height - 7, 1);
  const nearby = Array.from({ length: Math.max(0, tip.height - from + 1) }, (_, i) => tip.height - i);
  const heights = pending.hint && pending.hint <= tip.height ? [...new Set([pending.hint, ...nearby])] : nearby;
  for (const height of heights) {
    const { block } = await rpc<{ block: { data: { txs?: string[] } } }>("block", { height });
    const txs = block.data.txs ?? [];
    const hashes = await Promise.all(txs.map(hashTx));
    const index = hashes.indexOf(pending.hash);
    if (index < 0) continue;
    const { results } = await rpc<{
      results: { deliver_tx: Delivery[] };
    }>("block_results", { height });
    return interpret({ height, hash: pending.hash }, results.deliver_tx[index]);
  }
  return null;
}

export function walletError(raw: string) {
  const reasons: [RegExp, string][] = [
    [/both holders and both issuers must approve/i, "Both teams and both issuing desks must approve before the transfer can settle."],
    [/all holders must approve/i, "Every team must approve this proposal before it can settle."],
    [/draft changed/i, "The clinic draft changed. Review the latest version and try again."],
    [/slot changed|proposal is stale|appointment changed since preview|transfer is stale/i, "A booking changed. Review the current roster before creating a fresh proposal."],
    [/expired|invalid (transfer )?expiry/i, "The approval deadline passed or is outside the clinic window."],
    [/insufficient|deposit/i, "This wallet needs more Onyx faucet funds for fees and storage."],
    [/rejected|denied|cancelled|canceled/i, "Adena declined the request. You can try again."],
    [/open proposal/i, "Withdraw or finish your current proposal before creating another."],
    [/duplicate|already in use/i, "That member or alias is already registered."],
    [/invalid slot|conflicts/i, "That time or team conflicts with the current schedule."],
  ];
  return reasons.find(([pattern]) => pattern.test(raw))?.[1] || "The action could not complete. Refresh the clinic and review its current state.";
}

export const shortAddress = (value: string) => value ? `${value.slice(0, 7)}…${value.slice(-4)}` : "—";
export const localTime = (seconds: number) =>
  new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(seconds * 1000);
export const deadlineTime = (seconds: number) =>
  new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(seconds * 1000) + " WAT";
