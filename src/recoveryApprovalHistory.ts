import { CONSENT_REALM, NETWORK, RECOVERY_REALM, addressPattern } from "./chain.ts";
import type { Proposal, Receipt, Reservation, TxRef } from "./chain.ts";

type SignedRef = TxRef & { signer: string };
type Fixture = {
  chain?: string;
  synthetic?: boolean;
  duringClinic?: TxRef & {
    realm: string;
    clinic: number;
    proposal: number;
    settledAt: number;
    before: Reservation[];
    after: Reservation[];
    opened: TxRef;
    middleApprovals: SignedRef[];
    earlyRefusal?: SignedRef;
    finalSigner: string;
  };
};
export type Event = TxRef & { actor: string; action: string; rejected?: boolean };

export function recoveryProofPath(realm: string, clinic: number, proposal: number) {
  if (proposal !== 1) return;
  if (realm === CONSENT_REALM && clinic === 4) return "/hosted-recovery-v5-proof.json";
  if (realm === RECOVERY_REALM && clinic === 10) return "/hosted-recovery-proof.json";
  if (realm === RECOVERY_REALM && clinic === 1) return "/recovery-example.json";
}

function isReference(value: unknown): value is TxRef {
  if (!value || typeof value !== "object") return false;
  const { height, hash } = value as Partial<TxRef>;
  return typeof height === "number" && Number.isSafeInteger(height) && height > 0 &&
    typeof hash === "string" && /^[0-9A-F]{64}$/.test(hash);
}

function sameBooking(expected: Reservation | undefined, actual: Reservation) {
  return expected && expected.id === actual.id && expected.issuer === actual.issuer &&
    expected.holder === actual.holder && expected.alias === actual.alias && expected.start === actual.start &&
    expected.revision === actual.revision && expected.active === actual.active;
}

function sameRoster(expected: unknown, actual: Reservation[]) {
  return Array.isArray(expected) && expected.length === 4 && actual.length === 4 &&
    actual.every((slot, index) => sameBooking(expected[index], slot));
}

function isFourTeamRoster(value: unknown): value is Reservation[] {
  if (!Array.isArray(value) || value.length !== 4) return false;
  if (!value.every((slot): slot is Reservation => {
    if (!slot || typeof slot !== "object") return false;
    const { id, issuer, holder, alias, start, revision, active } = slot as Partial<Reservation>;
    return typeof id === "number" && Number.isSafeInteger(id) && id > 0 &&
      typeof issuer === "string" && addressPattern.test(issuer) && typeof holder === "string" && addressPattern.test(holder) &&
      typeof alias === "string" && alias.trim().length > 0 && typeof start === "number" && Number.isSafeInteger(start) && start > 0 &&
      typeof revision === "number" && Number.isSafeInteger(revision) && revision > 0 && active === true;
  })) return false;
  return new Set(value.map(slot => slot.holder)).size === 4 && new Set(value.map(slot => slot.id)).size === 4;
}

function readEvidence(fixture: unknown, realm: string, clinic: number, proposal: number) {
  if (!recoveryProofPath(realm, clinic, proposal) || !fixture || typeof fixture !== "object") return;
  const { chain, synthetic, duringClinic: evidence } = fixture as Fixture;
  if (chain !== NETWORK || synthetic !== true || !evidence || evidence.realm !== realm ||
      evidence.clinic !== clinic || evidence.proposal !== proposal || !Number.isSafeInteger(evidence.settledAt) ||
      evidence.settledAt <= 0 || !isFourTeamRoster(evidence.before) || !isFourTeamRoster(evidence.after)) return;
  if (!evidence.before.every((slot, index) => {
    const destination = (index + 1) % 4;
    const next = evidence.before[destination];
    return evidence.settledAt < slot.start && sameBooking(evidence.after[destination], {
      ...next, holder: slot.holder, alias: slot.alias, revision: next.revision + 1,
    });
  })) return;
  return evidence;
}

function approvalEvents(evidence: NonNullable<Fixture["duringClinic"]>): Event[] | undefined {
  const { opened, middleApprovals, earlyRefusal } = evidence;
  if (!Array.isArray(middleApprovals) || middleApprovals.length !== 2) return;
  const recordsRefusal = evidence.realm === RECOVERY_REALM && evidence.clinic === 1;
  if (recordsRefusal ? !isReference(earlyRefusal) : earlyRefusal !== undefined) return;
  const [second, third] = middleApprovals;
  const references = [opened, ...(earlyRefusal ? [earlyRefusal] : []), second, third, evidence];
  if (!references.every((event, index) => isReference(event) &&
      (index === 0 || references[index - 1].height < event.height)) ||
      new Set(references.map(event => event.hash)).size !== references.length) return;

  const [proposer, secondTeam, thirdTeam, finalTeam] = evidence.before;
  if (second.signer !== secondTeam.holder || (earlyRefusal && earlyRefusal.signer !== second.signer) ||
      third.signer !== thirdTeam.holder || evidence.finalSigner !== finalTeam.holder) return;

  return [
    { ...opened, actor: proposer.alias, action: "Proposed the rotation and approved their move" },
    ...(earlyRefusal ? [{ ...earlyRefusal, actor: secondTeam.alias, action: "Tried to settle before all teams approved", rejected: true }] : []),
    { ...second, actor: secondTeam.alias, action: "Approved their move" },
    { ...third, actor: thirdTeam.alias, action: "Approved their move" },
    { height: evidence.height, hash: evidence.hash, actor: finalTeam.alias, action: "Gave the final approval and settled all four bookings" },
  ];
}

export function recordedRecoveryApprovals(fixture: unknown, realm: string, clinic: number, proposal: number): Event[] | undefined {
  const evidence = readEvidence(fixture, realm, clinic, proposal);
  return evidence && approvalEvents(evidence);
}

export function recoveryApprovalHistory(fixture: unknown, realm: string, proposal: Proposal, receipt: Receipt): Event[] | undefined {
  const evidence = readEvidence(fixture, realm, receipt.clinic, receipt.proposal);
  if (!evidence || proposal.state !== "settled" || proposal.clinic !== receipt.clinic || proposal.id !== receipt.proposal ||
      evidence.height !== receipt.height || evidence.settledAt !== receipt.time || !sameRoster(evidence.before, receipt.before) ||
      !sameRoster(evidence.after, receipt.after) || proposal.moves.length !== 4 ||
      !proposal.moves.every((move, index) => move.approved && move.holder === receipt.before[index].holder &&
        sameBooking(move.gives, receipt.before[index]) && sameBooking(move.receives, receipt.after[(index + 1) % 4]))) return;
  return approvalEvents(evidence);
}
