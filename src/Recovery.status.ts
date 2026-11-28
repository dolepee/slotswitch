import { RECOVERY_REALM } from "./chain.ts";
import { allowClinicLink, clinicHref } from "./routes.ts";

export const maxStatusProposals = 12;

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

export function recoveryStatusHref(clinicId: number, realm: string, ids: number[], origin: string) {
  const url = new URL(clinicHref(clinicId, realm) + "/recovery", origin);
  url.hash = new URLSearchParams({ status: JSON.stringify({ version: 1, clinicId, realm, payload: ids }) }).toString();
  return url.href;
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
