import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {existsSync, readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const read = path => readFileSync(new URL("../" + path, import.meta.url));
const text = path => read(path).toString("utf8");
const exists = path => existsSync(new URL("../" + path, import.meta.url));

function practice() {
  const module = {exports: {}};
  runInNewContext(text("public/booth-rescue/practice.js"), {module, exports: module.exports});
  return module.exports;
}

test("packaged Booth Rescue practice/assets/proof match their source manifest", () => {
  const rows = text("docs/booth-rescue-static-assets.sha256").trim().split("\n");
  assert.equal(rows.length, 8);
  for (const row of rows) {
    const match = /^([a-f0-9]{64}) {2}(public\/[A-Za-z0-9/.\-]+)$/.exec(row);
    assert.ok(match, row);
    const [, hash, path] = match;
    assert.equal(createHash("sha256").update(read(path)).digest("hex"), hash, path);
  }
  const html = text("public/booth-rescue/index.html");
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /href="\/booth-rescue-proof\.html"/);
  assert.match(html, /src="\.\/practice\.js"/);
  assert.ok(exists("public/fonts/bricolage-grotesque-latin.woff2"));
});

test("proof is script-free and keeps booking and intake rehearsals separate", () => {
  const proof = text("public/booth-rescue-proof.html");
  assert.doesNotMatch(proof, /<script\b/i);
  assert.match(proof, /Booking recovery · 24 Onyx calls/);
  assert.match(proof, /Review requests · 16 Onyx calls, intake v2/);
  assert.match(proof, /Neither is a mainnet run/);
  assert.match(proof, /slotswitch\/v1:1">Read the signed Onyx clinic roster/);
  assert.match(proof, /intake\/v2">Intake v2/);
  assert.match(proof, /Former holder refused/);
  assert.equal([...proof.matchAll(/\/tx\?hash=0x[0-9a-f]{64}/g)].length, 5);
});

test("both Booth Rescue routes retain the confirmed holders and both vetoes preserve the original roster", () => {
  const {settle} = practice();
  const cases = [
    [[false, false], "earlier", ["Team C", "Team A", "Team B", null], 3],
    [[false, true], "earlier", ["Team C", "Team A", "Team B", null], 3],
    [[true, false], "later", ["Team C", "Team A", null, "Team B"], 3],
    [[true, true], "held", ["Team A", "Team B", null, null], 2],
  ];
  for (const [vetoes, branch, after, booked] of cases) {
    const result = settle(...vetoes);
    assert.equal(result.branch, branch);
    assert.deepEqual([...result.after], after);
    assert.equal(result.booked, booked);
  }
});

test("separate review practice refuses the previous holder, a repeat, and a fully vetoed rescue", () => {
  const {settle, intake} = practice();
  const decision = settle(true, false);
  assert.equal(intake(decision, "Team A", null).allowed, false);
  const allowed = intake(decision, "Team C", null);
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.claimedBy, "Team C");
  assert.equal(intake(decision, "Team C", allowed.claimedBy).allowed, false);
  assert.equal(intake(settle(true, true), "Team C", null).allowed, false);
});
