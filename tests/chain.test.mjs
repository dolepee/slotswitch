import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decodeResponse, normalHash, parseClinic, parseProposal, parseReceipt, parseReservation } from "../src/chain.ts";

const reads = JSON.parse(readFileSync(new URL("./fixtures/gnodev-reads.json", import.meta.url), "utf8"));
const read = (query) => decodeResponse(reads[query]);

test("decodes the exact roster, wallet addresses, chain seconds and revisions returned by Gno", () => {
  const clinic = parseClinic(read("Clinic(1)"));
  assert.equal(clinic.id, 1);
  assert.equal(clinic.accepted, true);
  assert.equal(clinic.revision, 5);
  assert.equal(clinic.issuers.length, 2);
  assert.match(clinic.issuers[0], /^g1[a-z0-9]{38}$/);
  assert.equal(clinic.teams[0].alias, "Team A");
  assert.equal(clinic.start - clinic.cutoff, 60);

  const roster = read("Roster(1)").map(parseReservation);
  assert.equal(roster.length, 4);
  assert.equal(roster[1].active, false);
  assert.equal(roster[3].active, true);
  assert.equal(roster[3].alias, "Team D");
  assert.equal(roster[1].start - roster[0].start, 900);
});

test("reads settled receipts independently of the later roster", () => {
  const proposal = parseProposal(read("Proposal(1,1)"));
  const receipt = parseReceipt(read("Receipt(1,1)"));
  assert.equal(proposal.state, "settled");
  assert.ok(proposal.moves.every(move => move.approved));
  assert.equal(receipt.height > 0, true);
  assert.deepEqual(receipt.before.map(slot => slot.alias), ["Team A", "Team B", "Team C"]);
  assert.deepEqual(receipt.after.map(slot => slot.alias), ["Team C", "Team A", "Team B"]);
  assert.deepEqual(receipt.before.map(slot => slot.issuer), receipt.after.map(slot => slot.issuer));
});

test("decodes a vacant appointment's typed empty alias and address", () => {
  const payload = structuredClone(reads["Roster(1)"]);
  const fields = payload.results[0].V.Base.List[0].V.Fields;
  fields[2].V.value = "";
  fields[3] = { T: { "@type": "/gno.PrimitiveType", value: "16" } };

  const slot = parseReservation(decodeResponse(payload)[0]);
  assert.equal(slot.holder, "");
  assert.equal(slot.alias, "");
  assert.equal(slot.active, true);
  delete fields[1].V;
  assert.throws(() => parseReservation(decodeResponse(payload)[0]), /Expected Gno string/);
});

test("normalizes the Adena base64 hash for committed Onyx lookup", () => {
  const hash = "FC861610855504FDE54CE7E0188FABB35DFE13EF0FAD1C349966456BFE0EBF30";
  assert.equal(normalHash("/IYWEIVVBP3lTOfgGI+rs13+E+8PrRw0mWZFa/4OvzA="), hash);
  assert.equal(normalHash("0x" + hash.toLowerCase()), hash);
  assert.throws(() => normalHash("AA=="), /invalid transaction hash/);
});
