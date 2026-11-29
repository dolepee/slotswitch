import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CONSENT_REALM, RECOVERY_REALM, decodeResponse, evaluate, normalHash, parseClinic, parseProposal, parseReceipt, parseReservation, readOnyxBalance, readRosterWithConfirmations, readTip } from "../src/chain.ts";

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

const balanceAddress = "g1e6gxg5tvc55mwsn7t7dymmlasratv7mkv0rap2";
const bankResponse = (base) => Response.json({ result: { response: { Height: "0", ResponseBase: base } } });
const encodeCoins = (coins) => Buffer.from(JSON.stringify(coins)).toString("base64");

test("reads exact V5 roster confirmation in one query and rejects mismatched status data", async t => {
  const state = reads["Roster(1)"];
  const flags = [true, false, false, true].map(value => ({
    T: { value: "4" }, N: Buffer.from([Number(value)]).toString("base64"),
  }));
  let receivedFlags = flags;
  const fetch = t.mock.method(globalThis, "fetch", async input => {
    const url = new URL(input);
    const expression = Buffer.from(url.searchParams.get("data").slice(2), "hex").toString("utf8");
    assert.ok(expression.startsWith(CONSENT_REALM + "."));
    assert.ok(expression.includes("Roster(1)"));
    assert.ok(expression.includes("BookingConfirmed(1,row.ID,row.Revision)"));
    const payload = { results: [{ V: { "@type": "/gno.StructValue", Fields: [
      state.results[0], { V: { "@type": "/gno.ArrayValue", List: receivedFlags } },
    ] } }] };
    return bankResponse({ Data: encodeCoins(payload) });
  });

  const roster = await readRosterWithConfirmations(1, CONSENT_REALM);
  assert.deepEqual(roster, read("Roster(1)").map(parseReservation).map((booking, index) =>
    booking.active && booking.holder ? { ...booking, holderConfirmed: [true, false, false, true][index] } : booking));
  assert.equal(fetch.mock.callCount(), 1);
  receivedFlags = flags.slice(1);
  await assert.rejects(readRosterWithConfirmations(1, CONSENT_REALM), /invalid roster confirmation view/);
  receivedFlags = [flags[0], flags[1], { T: { value: "32" } }, flags[3]];
  await assert.rejects(readRosterWithConfirmations(1, CONSENT_REALM), /Expected Gno boolean/);
  await assert.rejects(readRosterWithConfirmations(1, RECOVERY_REALM), /Invalid clinic/);
  await assert.rejects(readRosterWithConfirmations(0, CONSENT_REALM), /Invalid clinic/);
  assert.equal(fetch.mock.callCount(), 3);
});

test("reads the exact native Onyx balance and distinguishes genuine zero", async t => {
  let coins = "537472ugnot";
  t.mock.method(globalThis, "fetch", async input => {
    const url = new URL(input);
    assert.equal(url.pathname, "/abci_query");
    assert.equal(url.searchParams.get("path"), `"bank/balances/${balanceAddress}"`);
    return bankResponse({ Data: encodeCoins(coins), Error: null });
  });

  assert.equal(await readOnyxBalance(balanceAddress), "537472");
  coins = "7/gno.land/r/demo/foo:ugnot,9223372036854775807ugnot";
  assert.equal(await readOnyxBalance(balanceAddress), "9223372036854775807");
  coins = "50fakeugnot";
  assert.equal(await readOnyxBalance(balanceAddress), "0");
  coins = "";
  assert.equal(await readOnyxBalance(balanceAddress), "0");
});

test("an invalid address, malformed balance, or RPC error never appears funded or empty", async t => {
  const moduleError = () => bankResponse({ Data: encodeCoins("1ugnot"), Error: { "@type": "/std.InternalError" } });
  let respond = moduleError;
  const fetch = t.mock.method(globalThis, "fetch", async () => respond());

  await assert.rejects(readOnyxBalance("bad-address"), /valid Onyx address/);
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(readOnyxBalance(balanceAddress), /could not read this balance/);
  respond = () => bankResponse({ Error: null });
  await assert.rejects(readOnyxBalance(balanceAddress), /no balance data/);
  respond = () => bankResponse({ Data: "!!!" });
  await assert.rejects(readOnyxBalance(balanceAddress), /invalid balance data/);
  for (const coins of [null, 12, "1ugnot,2ugnot", "0ugnot", "2ugnot,", "9223372036854775808ugnot"]) {
    respond = () => bankResponse({ Data: encodeCoins(coins) });
    await assert.rejects(readOnyxBalance(balanceAddress), /invalid balance data/);
  }
  respond = () => new Response(null, { status: 403 });
  await assert.rejects(readOnyxBalance(balanceAddress), /HTTP 403/);
});

test("recovers an Onyx read after a single gateway failure", async t => {
  const blockTime = "2026-11-28T20:30:00Z";
  let calls = 0;
  const fetch = t.mock.method(globalThis, "fetch", async () => ++calls === 1
    ? new Response(null, { status: 503 })
    : Response.json({ result: {
      node_info: { network: "onyx-1" },
      sync_info: { latest_block_height: "1482000", latest_block_time: blockTime },
    } }));

  assert.deepEqual(await readTip(), { height: 1482000, time: Date.parse(blockTime) / 1000 });
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(fetch.mock.calls[0].arguments[0], fetch.mock.calls[1].arguments[0]);
});

test("does not retry a rejected query and bounds retries during an outage", async t => {
  const refused = t.mock.method(globalThis, "fetch", async () => Response.json({ error: { message: "Invalid query." } }));
  await assert.rejects(readTip(), /Invalid query/);
  assert.equal(refused.mock.callCount(), 1);
  refused.mock.restore();

  const unavailable = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  await assert.rejects(readTip(), /HTTP 503/);
  assert.equal(unavailable.mock.callCount(), 3);
});

test("uses the official read alternate only on a current synced Onyx tip", async t => {
  let network = "onyx-1";
  let time = new Date().toISOString();
  const host = "rpc.latest.testnets.gno.land";
  const fetch = t.mock.method(globalThis, "fetch", async input => {
    const url = new URL(input);
    if (url.host !== host) return new Response(null, { status: 503 });
    if (url.pathname === "/status") return Response.json({ result: {
      node_info: { network },
      sync_info: { latest_block_height: "1900000", latest_block_time: time, catching_up: false },
    } });
    return Response.json({ result: { response: { ResponseBase: {
      Data: Buffer.from(JSON.stringify(reads["Clinic(1)"])).toString("base64"),
    } } } });
  });
  assert.equal(parseClinic(await evaluate("Clinic(1)")).id, 1);
  assert.deepEqual(fetch.mock.calls.map(call => new URL(call.arguments[0]).pathname), ["/abci_query", "/abci_query", "/status", "/abci_query"]);

  network = "new-testnet-1";
  await assert.rejects(evaluate("Clinic(1)"), /HTTP 503/);
  assert.equal(fetch.mock.callCount(), 8);

  network = "onyx-1";
  time = "2020-01-01T00:00:00Z";
  await assert.rejects(evaluate("Clinic(1)"), /HTTP 503/);
  assert.equal(fetch.mock.callCount(), 12);
});
