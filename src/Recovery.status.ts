import { RECOVERY_REALM, readProposal, readRoster, readTip } from "./chain.ts";
import { allowClinicLink, clinicHref } from "./routes.ts";

export const maxStatusProposals = 12;

export async function readRecoveryStatusSnapshot(clinic: number, realm: string, ids: readonly number[]) {
  const { height } = await readTip();
  if (height <= 0) throw new Error("Onyx has no confirmed block to read.");
  const [roster, proposals] = await Promise.all([
    readRoster(clinic, realm, height),
    Promise.all(ids.map(id => readProposal(clinic, id, realm, height))),
  ]);
  if (proposals.some((proposal, index) => proposal.clinic !== clinic || proposal.id !== ids[index])) {
    throw new Error("Onyx returned an unexpected proposal.");
  }
  return { height, roster, proposals };
}

export function statusProposalIds(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length > maxStatusProposals ||
      !value.every(id => Number.isSafeInteger(id) && id > 0) || new Set(value).size !== value.length) return;
  return value;
}

export function readStatusLink(value: unknown, clinicId: number, realm: string) {
  if (realm !== RECOVERY_REALM || typeof value !== "object" || !value) return;
  const link = value as { version?: unknown; clinicId?: unknown; realm?: unknown; payload?: unknown };
  if (Object.keys(link).length !== 4 || link.version !== 1 || link.clinicId !== clinicId || link.realm !== realm) return;
  const ids = statusProposalIds(link.payload);
  return ids?.length ? ids : undefined;
}

function recoveryTrackingHref(clinicId: number, realm: string, ids: number[], origin: string, key: "status" | "track") {
  const url = new URL(clinicHref(clinicId, realm) + "/recovery", origin);
  url.hash = new URLSearchParams({ [key]: JSON.stringify({ version: 1, clinicId, realm, payload: ids }) }).toString();
  return url.href;
}

export function recoveryStatusHref(clinicId: number, realm: string, ids: number[], origin: string) {
  return recoveryTrackingHref(clinicId, realm, ids, origin, "status");
}

export function recoveryHandoffHref(clinicId: number, realm: string, id: number, origin: string) {
  return recoveryTrackingHref(clinicId, realm, [id], origin, "track");
}

export function recoveryTrackingKey(clinicId: number, realm: string) {
  return `slotswitch-recovery-status:${realm}:${clinicId}`;
}

export function readTrackedExchanges(key: string, fallback: number[] = []): number[] {
  try { return statusProposalIds(JSON.parse(localStorage.getItem(key) ?? "null")) ?? []; }
  catch { return fallback; }
}

export function saveTrackedExchanges(key: string, ids: number[]): boolean {
  try { localStorage.setItem(key, JSON.stringify(ids)); return true; }
  catch { return false; }
}

export function proposalIdFromLink(value: string, clinicId: number, realm: string, origin: string) {
  if (realm !== RECOVERY_REALM || value.length > 512) return;
  const path = allowClinicLink(value.trim(), origin, [4]);
  const prefix = clinicHref(clinicId, realm) + "/proposal/";
  if (!path?.startsWith(prefix)) return;
  const suffix = path.slice(prefix.length).replace(/\/$/, "");
  if (!/^[1-9]\d*$/.test(suffix)) return;
  const id = Number(suffix);
  if (Number.isSafeInteger(id)) return id;
}
