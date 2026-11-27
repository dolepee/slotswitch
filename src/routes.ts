import { REALM, RELEASE_REALM, TRANSFER_REALM } from "./chain.ts";

export function clinicHref(id: number, realm = REALM) {
  const prefix = realm === RELEASE_REALM ? "/v3" : realm === TRANSFER_REALM ? "/v2" : "";
  return `${prefix}/clinic/${id}`;
}

export function clinicLabel(id: number, realm = REALM) {
  return realm === TRANSFER_REALM ? `Previous transfer clinic #${id}` :
    realm === REALM ? `Original clinic #${id}` : `Clinic #${id}`;
}

export function proposalHref(clinic: number, id: number, realm = REALM) {
  return `${clinicHref(clinic, realm)}/proposal/${id}`;
}

export function transferRoot(realm: string) {
  return realm === RELEASE_REALM ? "/v3/transfers" : "/transfers";
}

export function allowClinicLink(value: string, origin: string, enableV3: boolean) {
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin && url.origin !== "https://slotswitch.dolepee.com") return;
    if (url.username || url.password) return;
    const match = /^\/(v[23]\/)?clinic\/([1-9]\d*)(?:\/(?:recovery|proposal\/([1-9]\d*)))?\/?$/.exec(url.pathname);
    if (!match || (!enableV3 && match[1] === "v3/") || !Number.isSafeInteger(Number(match[2])) ||
        (match[3] && !Number.isSafeInteger(Number(match[3])))) return;
    return url.pathname + url.search + url.hash;
  } catch { return; }
}
