import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { RECOVERY_REALM, REALM } from "../src/chain.ts";
import { proposalIdFromLink, readRecoveryStatusSnapshot, readStatusLink, recoveryHandoffHref, recoveryStatusHref, statusProposalIds } from "../src/Recovery.status.ts";

const origin = "https://slotswitch.dolepee.com";

test("a tracking refresh pins both rosters and all proposal reads to one committed height", async t => {
  const reads = JSON.parse(readFileSync(new URL("./fixtures/gnodev-reads.json", import.meta.url), "utf8"));
  const requested = [];
  t.mock.method(globalThis, "fetch", async input => {
    const url = new URL(input);
    if (url.pathname === "/status") return Response.json({ result: {
      node_info: { network: "onyx-1" },
      sync_info: { latest_block_height: "1484011", latest_block_time: "2026-11-28T21:00:04Z" },
    } });
    const data = Buffer.from(url.searchParams.get("data").slice(2), "hex").toString("utf8");
    const expression = data.slice(RECOVERY_REALM.length + 1);
    requested.push([expression, url.searchParams.get("height")]);
    assert.ok(reads[expression]);
    return Response.json({ result: { response: { ResponseBase: { Data: Buffer.from(JSON.stringify(reads[expression])).toString("base64") } } } });
  });
  const snapshot = await readRecoveryStatusSnapshot(1, RECOVERY_REALM, [1, 5]);
  assert.equal(snapshot.height, 1484011);
  assert.equal(snapshot.roster.length, 4);
  assert.deepEqual(snapshot.proposals.map(proposal => proposal.id), [1, 5]);
  assert.deepEqual(requested, [
    ["Roster(1)", "1484011"], ["Proposal(1,1)", "1484011"], ["Proposal(1,5)", "1484011"],
  ]);
});

test("a recovery status link carries only its version, clinic, realm and proposal ids", () => {
  const url = new URL(recoveryStatusHref(42, RECOVERY_REALM, [8, 15], origin));
  assert.equal(url.pathname, "/v4/clinic/42/recovery");
  assert.equal(url.search, "");
  const decoded = JSON.parse(new URLSearchParams(url.hash.slice(1)).get("status"));
  assert.deepEqual(decoded, { version: 1, clinicId: 42, realm: RECOVERY_REALM, payload: [8, 15] });
  assert.deepEqual(readStatusLink(decoded, 42, RECOVERY_REALM), [8, 15]);
  assert.equal(readStatusLink(decoded, 43, RECOVERY_REALM), undefined);
  assert.equal(readStatusLink(decoded, 42, REALM), undefined);
  assert.equal(readStatusLink({ ...decoded, version: 2 }, 42, RECOVERY_REALM), undefined);
  assert.equal(readStatusLink({ ...decoded, availability: ["private data"] }, 42, RECOVERY_REALM), undefined);
});

test("proposal links must resolve to the selected V4 clinic and a safe identifier", () => {
  assert.equal(proposalIdFromLink(`${origin}/v4/clinic/42/proposal/15`, 42, RECOVERY_REALM, origin), 15);
  assert.equal(proposalIdFromLink("/v4/clinic/42/proposal/8/", 42, RECOVERY_REALM, origin), 8);
  for (const url of ["/v3/clinic/42/proposal/8", "/v4/clinic/43/proposal/8", "/v4/clinic/42/recovery#status=8",
    "/v4/clinic/42/proposal/8?next=9", "/v4/clinic/42/proposal/8%29", "/v4/clinic/42/proposal/9007199254740992",
    "https://elsewhere.example/v4/clinic/42/proposal/8", "https://user@slotswitch.dolepee.com/v4/clinic/42/proposal/8"] ) {
    assert.equal(proposalIdFromLink(url, 42, RECOVERY_REALM, origin), undefined, url);
  }
});

test("the organizer handoff opens the same clinic and shares only one confirmed proposal ID", () => {
  const url = new URL(recoveryHandoffHref(42, RECOVERY_REALM, 15, origin));
  assert.equal(url.pathname, "/v4/clinic/42/recovery");
  assert.equal(url.search, "");
  const fields = new URLSearchParams(url.hash.slice(1));
  assert.deepEqual([...fields.keys()], ["track"]);
  const handoff = JSON.parse(fields.get("track"));
  assert.deepEqual(handoff, { version: 1, clinicId: 42, realm: RECOVERY_REALM, payload: [15] });
  assert.deepEqual(readStatusLink(handoff, 42, RECOVERY_REALM), [15]);
  assert.equal(readStatusLink(handoff, 43, RECOVERY_REALM), undefined);
});

test("shared proposal lists stay bounded and reject duplicates or malformed ids", () => {
  assert.equal(statusProposalIds(Array.from({ length: 12 }, (_, i) => i + 1)).length, 12);
  for (const list of [[0], [-1], [1, 1], [1.3], ["4"], [Number.MAX_SAFE_INTEGER + 1],
    Array.from({ length: 13 }, (_, i) => i + 1)]) assert.equal(statusProposalIds(list), undefined);
});
