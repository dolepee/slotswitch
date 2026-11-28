import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  NETWORK, REALM, RECOVERY_REALM, RELEASE_REALM, TRANSFER_REALM, findResult, isSlotSwitchRealm, realmForVersion, versionForRealm,
} from "../src/chain.ts";

const account = "g1" + "q".repeat(38);
const chainTip = height => ({
  node_info: { network: NETWORK },
  sync_info: { latest_block_height: String(height), latest_block_time: "2026-11-27T09:00:00Z" },
});
const delivered = { ResponseBase: { Data: Buffer.from("(9 int)").toString("base64"), Error: null } };
const known = Buffer.from("Acknowledged transfer request");
const hashOf = raw => createHash("sha256").update(raw).digest("hex").toUpperCase();
const knownHash = hashOf(known);
const pending = { hash: knownHash, start: 100, account, action: "Transfer proposal", realm: TRANSFER_REALM };

function mockRPC(t, handler) {
  t.mock.method(globalThis, "fetch", async input => {
    const url = new URL(input);
    return Response.json(await handler(url.pathname.slice(1), url.searchParams));
  });
}

function field(tag, value) {
  const bytes = Buffer.from(value);
  const length = bytes.length < 128 ? [bytes.length] : [128 + bytes.length % 128, Math.floor(bytes.length / 128)];
  return Buffer.concat([Buffer.from([tag, ...length]), bytes]);
}

function signedCall(holder, realm, method, args, extraFields = []) {
  const body = Buffer.concat([field(10, holder), ...extraFields, field(34, realm), field(42, method), ...args.map(arg => field(50, arg))]);
  const message = field(10, Buffer.concat([field(10, "/vm.m_call"), field(18, body)]));
  return Buffer.concat([message, field(18, "fee and gas")]);
}

test("resolves a verified indexed transaction without relying on status", async t => {
  const calls = [];
  mockRPC(t, (method, params) => {
    calls.push(method);
    assert.equal(params.get("hash"), "0x" + knownHash);
    return { result: { height: "108", tx: known.toString("base64"), tx_result: delivered } };
  });
  const lookup = await findResult(pending);
  assert.deepEqual(calls, ["tx"]);
  assert.deepEqual(lookup.result, { ref: { height: 108, hash: knownHash }, returnID: 9, error: undefined });
});

test("resumes a bounded committed-block scan when the chain tip has advanced", async t => {
  const searched = [];
  mockRPC(t, (method, params) => {
    const height = Number(params.get("height"));
    if (method === "tx") return { error: { message: "Index unavailable" } };
    if (method === "status") return { result: chainTip(900) };
    if (method === "block_results") {
      assert.equal(height, 108);
      return { result: { results: { deliver_tx: [delivered] } } };
    }
    assert.equal(method, "block");
    searched.push(height);
    const txs = height === 108 ? [known.toString("base64")] : [];
    return { result: { block: { header: { height, chain_id: NETWORK }, data: { txs } } } };
  });
  const first = await findResult(pending);
  assert.equal(first.result, undefined);
  assert.equal(first.progress.nextHeight, 106);
  assert.deepEqual(searched, [100, 101, 102, 103, 104, 105]);
  const second = await findResult({ ...pending, ...first.progress });
  assert.equal(second.result?.ref.height, 108);
  assert.deepEqual(searched, [100, 101, 102, 103, 104, 105, 106, 107, 108]);
});

test("keeps earlier scan progress and retries a matched block if delivery is unavailable", async t => {
  let outages = 0;
  const searched = [];
  mockRPC(t, (method, params) => {
    const height = Number(params.get("height"));
    if (method === "tx") return { error: { message: "Hash not indexed" } };
    if (method === "status") return { result: chainTip(110) };
    if (method === "block_results") return ++outages === 1 ? { error: { message: "Delivery unavailable" } } :
      { result: { results: { deliver_tx: [delivered] } } };
    assert.equal(method, "block");
    searched.push(height);
    return { result: { block: { data: { txs: height === 102 ? [known.toString("base64")] : [] } } } };
  });
  const first = await findResult(pending);
  assert.equal(first.unavailable, true);
  assert.equal(first.progress.nextHeight, 102);
  assert.equal(first.progress.locatedHeight, 102);
  const second = await findResult({ ...pending, ...first.progress });
  assert.equal(second.result?.ref.height, 102);
  assert.deepEqual(searched, [100, 101, 102, 102]);
});

test("reconciles an unknown submission only with the exact signed call from the expected block window", async t => {
  const method = "ProposeTransfer";
  const args = ["1", "3", "1", "2", "8", "4", "1795770060"];
  const raw = signedCall(account, RELEASE_REALM, method, args);
  const candidate = hashOf(raw);
  let height = 120;
  mockRPC(t, (method, params) => {
    assert.equal(method, "tx");
    assert.equal(params.get("hash"), "0x" + candidate);
    return { result: { height, tx: raw.toString("base64"), tx_result: delivered } };
  });
  const intention = { candidate, start: 100, account, method, args, realm: RELEASE_REALM, action: "Transfer proposal" };
  assert.equal((await findResult(intention)).result?.returnID, 9);
  assert.equal((await findResult({ ...intention, args: [...args.slice(0, 6), "1795770120"] })).mismatch, true);
  assert.equal((await findResult({ ...intention, account: "g1" + "y".repeat(38) })).mismatch, true);
  assert.equal((await findResult({ ...intention, realm: TRANSFER_REALM })).mismatch, true);
  height = 99;
  assert.equal((await findResult(intention)).mismatch, true);
});

test("reports a confirmed contract cancellation separately from wallet rejection", async t => {
  mockRPC(t, () => ({ result: { height: 108, tx: known.toString("base64"),
    tx_result: { ResponseBase: { Error: { "@type": "/vm.ExecutionError" }, Log: "panic: transfer is canceled" } } } }));
  const lookup = await findResult(pending);
  assert.equal(lookup.result?.error, "An issuing desk canceled the transfer before this transaction settled.");
});

test("accepts a wallet-edited native storage cap but refuses attached funds or an additional message", async t => {
  const intent = { start: 100, account, method: "SettleTransfer", args: ["7"], realm: RELEASE_REALM, action: "Transfer settlement" };
  let raw = signedCall(account, intent.realm, intent.method, intent.args, [field(26, "1000000ugnot")]);
  mockRPC(t, () => ({ result: { height: 108, tx: raw.toString("base64"), tx_result: delivered } }));
  const result = () => findResult({ ...intent, candidate: hashOf(raw) });
  assert.equal((await result()).result?.ref.height, 108);
  raw = signedCall(account, intent.realm, intent.method, intent.args, [field(18, "1ugnot"), field(26, "1000000ugnot")]);
  assert.equal((await result()).mismatch, true);
  raw = signedCall(account, intent.realm, intent.method, intent.args, [field(26, "1othercoin")]);
  assert.equal((await result()).mismatch, true);
  const only = signedCall(account, intent.realm, intent.method, intent.args);
  const second = field(10, Buffer.concat([field(10, "/vm.m_call"), field(18, "different operation")]));
  raw = Buffer.concat([only.subarray(0, -field(18, "fee and gas").length), second, field(18, "fee and gas")]);
  assert.equal((await result()).mismatch, true);
});

test("resolves supported realm versions exactly", () => {
  assert.deepEqual([1, 2, 3, 4].map(realmForVersion), [REALM, TRANSFER_REALM, RELEASE_REALM, RECOVERY_REALM]);
  assert.deepEqual([REALM, TRANSFER_REALM, RELEASE_REALM, RECOVERY_REALM, RELEASE_REALM + "/other"].map(versionForRealm), [1, 2, 3, 4, undefined]);
  assert.equal(isSlotSwitchRealm(RELEASE_REALM + "/other"), false);
});
