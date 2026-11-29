import { REALM, TRANSFER_REALM, versionForRealm } from "./chain.ts";

export function realmPrefix(realm: string) {
  const version = versionForRealm(realm);
  return version && version > 1 ? `/v${version}` : "";
}

export function clinicHref(id: number, realm = REALM) {
  return `${realmPrefix(realm)}/clinic/${id}`;
}

export function clinicLabel(id: number, realm = REALM) {
  return realm === TRANSFER_REALM ? `Previous transfer clinic #${id}` :
    realm === REALM ? `Original clinic #${id}` : `Clinic #${id}`;
}

export function proposalHref(clinic: number, id: number, realm = REALM) {
  return `${clinicHref(clinic, realm)}/proposal/${id}`;
}

export function transferRoot(realm: string) {
  return (realm === TRANSFER_REALM ? "" : realmPrefix(realm)) + "/transfers";
}

export function allowClinicLink(value: string, origin: string, enabledVersions: readonly number[]) {
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin && url.origin !== "https://slotswitch.dolepee.com") return;
    if (url.username || url.password) return;
    const match = /^\/(?:v([2345])\/)?clinic\/([1-9]\d*)(?:\/(?:recovery|proposal\/([1-9]\d*)))?\/?$/.exec(url.pathname);
    if (!match || (match[1] && !enabledVersions.includes(Number(match[1]))) || !Number.isSafeInteger(Number(match[2])) ||
        (match[3] && !Number.isSafeInteger(Number(match[3])))) return;
    return url.pathname + url.search + url.hash;
  } catch { return; }
}
