import { hasRecoveryWorkspace, readRecoveryView, versionForRealm } from "./chain.ts";
import { allowClinicLink, clinicHref } from "./routes.ts";

export const maxStatusProposals = 12;

export const readRecoveryStatusSnapshot = readRecoveryView;

export function statusProposalIds(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length > maxStatusProposals ||
      !value.every(id => Number.isSafeInteger(id) && id > 0) || new Set(value).size !== value.length) return;
  return value;
}

export function readStatusLink(value: unknown, clinicId: number, realm: string) {
  if (!hasRecoveryWorkspace(realm) || typeof value !== "object" || !value) return;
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
  const version = versionForRealm(realm);
  if (!hasRecoveryWorkspace(realm) || version === undefined || value.length > 512) return;
  const path = allowClinicLink(value.trim(), origin, [version]);
  const prefix = clinicHref(clinicId, realm) + "/proposal/";
  if (!path?.startsWith(prefix)) return;
  const suffix = path.slice(prefix.length).replace(/\/$/, "");
  if (!/^[1-9]\d*$/.test(suffix)) return;
  const id = Number(suffix);
  if (Number.isSafeInteger(id)) return id;
}
