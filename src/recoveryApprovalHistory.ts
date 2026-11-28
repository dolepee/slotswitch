import { NETWORK, RECOVERY_REALM } from "./chain.ts";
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
type Event = TxRef & { actor: string; action: string; rejected?: boolean };

export function isRecordedRecovery(realm: string, clinic: number, proposal: number) {
  return realm === RECOVERY_REALM && (clinic === 1 || clinic === 10) && proposal === 1;
}

export function recoveryProofPath(clinic: number) {
  return clinic === 10 ? "/hosted-recovery-proof.json" : "/recovery-example.json";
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

export function recoveryApprovalHistory(fixture: unknown, realm: string, proposal: Proposal, receipt: Receipt): Event[] | undefined {
  if (!isRecordedRecovery(realm, receipt.clinic, receipt.proposal) ||
      proposal.state !== "settled" || proposal.clinic !== receipt.clinic || proposal.id !== receipt.proposal ||
      !fixture || typeof fixture !== "object") return;
  const { chain, synthetic, duringClinic: evidence } = fixture as Fixture;
  if (chain !== NETWORK || synthetic !== true || !evidence || evidence.realm !== realm ||
      evidence.clinic !== receipt.clinic || evidence.proposal !== receipt.proposal || evidence.height !== receipt.height ||
      evidence.settledAt !== receipt.time || !sameRoster(evidence.before, receipt.before) ||
      !sameRoster(evidence.after, receipt.after) || proposal.moves.length !== 4 ||
      !proposal.moves.every((move, index) => move.approved && move.holder === receipt.before[index].holder &&
        sameBooking(move.gives, receipt.before[index]) && sameBooking(move.receives, receipt.after[(index + 1) % 4]))) return;

  const { opened, middleApprovals, earlyRefusal } = evidence;
  if (!Array.isArray(middleApprovals) || middleApprovals.length !== 2) return;
  if ((receipt.clinic === 1 && !isReference(earlyRefusal)) || (receipt.clinic === 10 && earlyRefusal !== undefined)) return;
  const [second, third] = middleApprovals;
  const references = [opened, ...(earlyRefusal ? [earlyRefusal] : []), second, third, evidence];
  if (!references.every((event, index) => isReference(event) &&
      (index === 0 || references[index - 1].height < event.height)) ||
      new Set(references.map(event => event.hash)).size !== references.length) return;

  const [proposer, secondTeam, thirdTeam, finalTeam] = receipt.before;
  if (second.signer !== secondTeam.holder || (earlyRefusal && earlyRefusal.signer !== second.signer) ||
      third.signer !== thirdTeam.holder || evidence.finalSigner !== finalTeam.holder ||
      new Set(receipt.before.map(slot => slot.holder)).size !== 4) return;

  return [
    { ...opened, actor: proposer.alias, action: "Proposed the rotation and approved their move" },
    ...(earlyRefusal ? [{ ...earlyRefusal, actor: secondTeam.alias, action: "Tried to settle before all teams approved", rejected: true }] : []),
    { ...second, actor: secondTeam.alias, action: "Approved their move" },
    { ...third, actor: thirdTeam.alias, action: "Approved their move" },
    { height: evidence.height, hash: evidence.hash, actor: finalTeam.alias, action: "Gave the final approval and settled all four bookings" },
  ];
}
