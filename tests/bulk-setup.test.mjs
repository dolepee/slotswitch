import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseSetupSheet, reviewSetup } from "../src/bulkSetup.ts";
import { decodeResponse, parseClinic } from "../src/chain.ts";

const fixtures = JSON.parse(readFileSync(new URL("./fixtures/gnodev-reads.json", import.meta.url), "utf8"));
const saved = parseClinic(decodeResponse(fixtures["Clinic(1)"]));
const [a, b, c, d] = saved.teams;
const wat = "2026-11-28 13:00";
const start = Date.parse("2026-11-28T13:00:00+01:00") / 1_000;
const cutoff = start + 3_600;
const clinic = { ...saved, start, cutoff, end: start + 3_600 };
const sheet = (entries) => ["alias,address,desk,start", ...entries.map(([team, desk, time]) =>
  [team.alias, team.address, desk, time].join(","))].join("\n");

test("reads a quoted spreadsheet export and converted WAT appointment time", () => {
  const text = `\uFEFFalias\taddress\tdesk\tstart\r\n"${a.alias}"\t"${a.address}"\tDesk A\t${wat}\r\n`;
  assert.deepEqual(parseSetupSheet(text), [{ ...a, appointment: { desk: "A", start } }]);
  assert.deepEqual(parseSetupSheet(`alias,address\n${b.alias},${b.address}`), [b]);
  const badChecksum = a.address.slice(0, -1) + (a.address.endsWith("q") ? "p" : "q");
  assert.throws(() => parseSetupSheet(`${a.alias},${badChecksum}`), /invalid Onyx address/);
  assert.throws(() => parseSetupSheet(sheet([[a, "A", "2026-02-30 13:00"]])), /WAT start/);
  assert.throws(() => parseSetupSheet(sheet([[a, "A", "2026-11-28T13:00Z"]])), /WAT start/);
  assert.throws(() => parseSetupSheet(sheet([[a, "A", wat], [{ ...b, alias: a.alias.toLowerCase() }, "B", wat]])), /repeats a public alias/);
  assert.throws(() => parseSetupSheet(sheet([[a, "A", wat], [a, "B", wat]])), /repeats an Onyx address/);
});

test("recomputes only unsigned enrollments after a batch and keeps acceptance separate", () => {
  const rows = parseSetupSheet(sheet([[a, "A", wat], [b, "B", wat]]));
  const draft = { ...clinic, accepted: false, teams: [a] };
  const [first, second] = reviewSetup(rows, draft, [], start, clinic.issuers[0]);
  assert.equal(first.status, "confirmed");
  assert.deepEqual(second.call, { method: "Enroll", args: [clinic.id, b.address, b.alias] });
  const after = reviewSetup(rows, { ...draft, teams: [a, b] }, [], start, clinic.issuers[0]);
  assert.equal(after.every(row => row.status === "confirmed" && !row.call), true);
  assert.equal(reviewSetup(rows, draft, [], start, clinic.issuers[1])[1].status, "needs review");
  assert.equal(reviewSetup(rows, draft, [], cutoff, clinic.issuers[0])[1].status, "needs review");
});

test("only the issuing desk can sign new appointments and earlier confirmations do not repeat", () => {
  const rows = parseSetupSheet(sheet([[a, "A", wat], [b, "B", wat], [c, "A", "2026-11-28 13:15"]]));
  const issued = { id: 1, issuer: clinic.issuers[0], holder: a.address, alias: a.alias, start, revision: 1, active: true };
  const deskA = reviewSetup(rows, clinic, [issued], start - 1, clinic.issuers[0]);
  assert.deepEqual(deskA.map(item => item.status), ["confirmed", "other desk", "ready"]);
  assert.deepEqual(deskA[2].call, { method: "Issue", args: [clinic.id, start + 900, c.address] });
  const deskB = reviewSetup(rows, clinic, [issued], start - 1, clinic.issuers[1]);
  assert.deepEqual(deskB.map(item => item.status), ["confirmed", "ready", "other desk"]);
  assert.deepEqual(deskB[1].call, { method: "Issue", args: [clinic.id, start, b.address] });
});

test("detects existing bookings, overlapping rows and boundary violations before signing", () => {
  const rows = parseSetupSheet(sheet([[a, "A", wat], [b, "A", "2026-11-28 13:05"], [c, "A", "2026-11-28 13:25"],
    [d, "A", "2026-11-28 13:50"]]));
  const occupied = { id: 1, issuer: clinic.issuers[1], holder: c.address, alias: c.alias, start: start + 900, revision: 1, active: true };
  const result = reviewSetup(rows, clinic, [occupied], start - 1, clinic.issuers[0]);
  assert.deepEqual(result.map(item => item.status), Array(4).fill("needs review"));
  assert.match(result[0].note, /overlaps another row/);
  assert.match(result[2].note, /already has an active appointment/);
  assert.match(result[3].note, /clinic window/);
});
