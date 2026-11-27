import { evaluate, parseReservation, TRANSFER_REALM, type Reservation } from "./chain.ts";

type Decoded = Awaited<ReturnType<typeof evaluate>>;
export type TransferRole = 0 | 1 | 2 | 3;
export type TransferState = "open" | "blocked" | "stale" | "expired" | "withdrawn" | "canceled" | "settled" | "closed";
export type TransferLeg = { clinic: number; before: Reservation; after: Reservation };
export type TransferParticipant = { role: TransferRole; account: string; approved: boolean };
export type Transfer = {
  id: number;
  state: TransferState;
  expiry: number;
  proposer: string;
  legs: TransferLeg[];
  participants: TransferParticipant[];
};
export type TransferReceipt = { id: number; height: number; time: number; legs: TransferLeg[] };

function fields(value: Decoded) {
  if (!Array.isArray(value)) throw new Error("Unexpected cross-clinic transfer record.");
  return value;
}

function parseLegs(value: Decoded) {
  return (value === null ? [] : fields(value)).map(leg => {
    const [clinic, before, after] = fields(leg);
    if (typeof clinic !== "number") throw new Error("Missing clinic in transfer.");
    return { clinic, before: parseReservation(before), after: parseReservation(after) };
  });
}

function parseParticipant(value: Decoded): TransferParticipant {
  const [role, account, approved] = fields(value);
  if ((role !== 0 && role !== 1 && role !== 2 && role !== 3) || typeof account !== "string" || typeof approved !== "boolean") {
    throw new Error("Unexpected transfer participant.");
  }
  return { role, account, approved };
}

function validState(value: Decoded): value is TransferState {
  return value === "open" || value === "blocked" || value === "stale" || value === "expired" || value === "withdrawn" ||
    value === "canceled" || value === "settled" || value === "closed";
}

export function parseTransfer(value: Decoded): Transfer {
  const [id, state, expiry, proposer, legsValue, participantsValue] = fields(value);
  if (typeof id !== "number" || !validState(state) || typeof expiry !== "number" ||
      (typeof proposer !== "string" && !(state === "closed" && proposer === null))) {
    throw new Error("Unexpected cross-clinic transfer.");
  }
  const legs = parseLegs(legsValue);
  const participants = (participantsValue === null ? [] : fields(participantsValue)).map(parseParticipant);
  if (state !== "closed") {
    const roles = legs[1]?.before.holder ? [0, 1, 2, 3] : [0, 2, 3];
    if (legs.length !== 2 || !legs[0].before.holder || participants.length !== roles.length ||
        roles.some(role => !participants.some(participant => participant.role === role))) {
      throw new Error("The transfer record does not match its appointments and approval roles.");
    }
  }
  return { id, state, expiry, proposer: proposer ?? "", legs, participants };
}

export function parseTransferReceipt(value: Decoded): TransferReceipt {
  const [id, height, time, legsValue] = fields(value);
  const legs = parseLegs(legsValue);
  if (typeof id !== "number" || typeof height !== "number" || typeof time !== "number" || legs.length !== 2) {
    throw new Error("Unexpected cross-clinic transfer receipt.");
  }
  return { id, height, time, legs };
}

export const readTransfer = async (id: number, realm = TRANSFER_REALM) => parseTransfer(await evaluate(`Transfer(${id})`, realm));
export const readTransferReceipt = async (id: number, realm = TRANSFER_REALM) =>
  parseTransferReceipt(await evaluate(`TransferReceipt(${id})`, realm));
