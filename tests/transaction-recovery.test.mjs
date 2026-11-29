import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  CONSENT_REALM, NETWORK, REALM, RECOVERY_REALM, RELEASE_REALM, TRANSFER_REALM, findResult, isSlotSwitchRealm, realmForVersion, versionForRealm,
} from "../src/chain.ts";
import { canReviewDismissedRequest, scanDismissedRequest } from "../src/wallet.ts";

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

function call(holder, realm, method, args, extraFields = []) {
  const body = Buffer.concat([field(10, holder), ...extraFields, field(34, realm), field(42, method), ...args.map(arg => field(50, arg))]);
  return field(10, Buffer.concat([field(10, "/vm.m_call"), field(18, body)]));
}

function signedCall(holder, realm, method, args, extraFields = []) {
  return Buffer.concat([call(holder, realm, method, args, extraFields), field(18, "fee and gas")]);
}

const pendingApproval = {
  start: 100, account, action: "Exchange approval", realm: RECOVERY_REALM, method: "Approve", args: ["10", "1", "true"],
};

test("dismissal review is limited to guarded single requests without evidence of signing", () => {
  assert.equal(canReviewDismissedRequest(pendingApproval), true);
  const confirm = { ...pendingApproval, method: "ConfirmBooking", args: ["10", "1", "2"] };
  assert.equal(canReviewDismissedRequest(confirm), false);
  assert.equal(canReviewDismissedRequest({ ...confirm, realm: CONSENT_REALM }), true);
  for (const constraint of [
    { hash: knownHash }, { candidate: knownHash }, { hadWalletHash: true }, { locatedHeight: 102 }, { hint: 102 },
    { realm: REALM }, { method: "Create", creation: "clinic" }, { calls: [pendingApproval] },
  ]) {
    assert.equal(canReviewDismissedRequest({ ...pendingApproval, ...constraint }), false, JSON.stringify(constraint));
  }
});

test("dismissal review only reaches a captured head after a contiguous exact-intent scan", async t => {
  const inspected = [];
  mockRPC(t, (method, params) => {
    if (method === "status") return { result: chainTip(112) };
    assert.equal(method, "block");
    const height = Number(params.get("height"));
    inspected.push(height);
    return { result: { block: { header: { height, chain_id: NETWORK }, data: { txs: [] } } } };
  });
  assert.equal((await scanDismissedRequest(pendingApproval, 100)).reachedHead, false);
  assert.deepEqual(inspected, []);
  const scan = await scanDismissedRequest(pendingApproval, 112);
  assert.equal(scan.reachedHead, true);
  assert.equal(scan.pending.nextHeight, 113);
  assert.deepEqual(inspected, Array.from({ length: 13 }, (_, index) => index + 100));
});

test("dismissal review holds an incomplete or interrupted lookup and reports a matching commitment", async t => {
  const raw = signedCall(account, RECOVERY_REALM, pendingApproval.method, pendingApproval.args);
  let failure = true;
  mockRPC(t, (method, params) => {
    if (method === "status") return { result: chainTip(122) };
    const height = Number(params.get("height"));
    if (method === "block_results") return { result: { results: { deliver_tx: [delivered] } } };
    assert.equal(method, "block");
    if (height === 104 && failure) return { error: { message: "Block temporarily unavailable" } };
    const txs = height === 119 ? [raw.toString("base64")] : [];
    return { result: { block: { header: { height, chain_id: NETWORK }, data: { txs } } } };
  });
  const interrupted = await scanDismissedRequest(pendingApproval, 122);
  assert.equal(interrupted.reachedHead, false);
  assert.equal(interrupted.search.unavailable, true);
  assert.equal(interrupted.pending.nextHeight, 104);
  failure = false;
  const incomplete = await scanDismissedRequest(pendingApproval, 122);
  assert.equal(incomplete.reachedHead, false);
  assert.equal(incomplete.pending.nextHeight, 118);
  const matching = await scanDismissedRequest(incomplete.pending, 122);
  assert.equal(matching.reachedHead, false);
  assert.deepEqual(matching.search.result?.ref, { height: 119, hash: hashOf(raw) });
});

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
  assert.deepEqual([1, 2, 3, 4, 5].map(realmForVersion), [REALM, TRANSFER_REALM, RELEASE_REALM, RECOVERY_REALM, CONSENT_REALM]);
  assert.deepEqual([REALM, TRANSFER_REALM, RELEASE_REALM, RECOVERY_REALM, CONSENT_REALM, RELEASE_REALM + "/other"].map(versionForRealm), [1, 2, 3, 4, 5, undefined]);
  assert.equal(isSlotSwitchRealm(RELEASE_REALM + "/other"), false);
});

test("anchors an acknowledged or recovered setup batch to the exact ordered, complete signed calls", async t => {
  const calls = [
    { method: "Enroll", args: ["7", "g1" + "c".repeat(38), "Team A"] },
    { method: "Enroll", args: ["7", "g1" + "d".repeat(38), "Team B"] },
  ];
  const intent = { start: 100, account, action: "Team enrollment batch", realm: RECOVERY_REALM, clinic: 7, calls };
  const fee = field(18, "fee and gas");
  const [first, second] = calls.map(entry => call(account, RECOVERY_REALM, entry.method, entry.args));
  let raw = Buffer.concat([first, second, fee]);
  let delivery = delivered;
  mockRPC(t, (method, params) => {
    assert.equal(method, "tx");
    assert.equal(params.get("hash"), "0x" + hashOf(raw));
    return { result: { height: 102, tx: raw.toString("base64"), tx_result: delivery } };
  });
  const find = (kind = "candidate") => findResult({ ...intent, [kind]: hashOf(raw) });
  assert.deepEqual((await find()).result?.ref, { height: 102, hash: hashOf(raw) });
  assert.equal((await find("hash")).result?.ref.height, 102);

  raw = Buffer.concat([second, first, fee]);
  assert.equal((await find("hash")).mismatch, true);
  raw = Buffer.concat([first, fee]);
  assert.equal((await find()).mismatch, true);
  raw = Buffer.concat([first, second, fee, first]);
  assert.equal((await find()).mismatch, true);
  raw = Buffer.concat([first, second, first, fee]);
  assert.equal((await find()).mismatch, true);
  raw = Buffer.concat([first, call("g1" + "y".repeat(38), RECOVERY_REALM, calls[1].method, calls[1].args), fee]);
  assert.equal((await find()).mismatch, true);
  raw = Buffer.concat([first, call(account, RECOVERY_REALM, calls[1].method, calls[1].args, [field(18, "1ugnot")]), fee]);
  assert.equal((await find()).mismatch, true);

  raw = Buffer.concat([first, call(account, RECOVERY_REALM, calls[1].method, calls[1].args, [field(26, "1000000ugnot")]), fee]);
  delivery = { ResponseBase: { Error: { "@type": "/vm.ExecutionError" }, Log: "panic: duplicate alias" } };
  assert.equal((await find()).result?.error, "That member or alias is already registered.");
});

test("recovers the exact committed setup batch without an Adena callback or hash", async t => {
  const calls = [
    { method: "Issue", args: ["7", "2", "1795770060"] },
    { method: "Issue", args: ["7", "3", "1795770960"] },
  ];
  const intent = { start: 100, account, action: "Appointment batch", realm: RECOVERY_REALM, clinic: 7, calls };
  const [first, second] = calls.map(entry => call(account, RECOVERY_REALM, entry.method, entry.args));
  const fee = field(18, "fee and gas");
  const incomplete = Buffer.concat([first, fee]);
  const signed = Buffer.concat([first, second, fee]);
  const searched = [];
  mockRPC(t, (method, params) => {
    if (method === "status") return { result: chainTip(113) };
    const height = Number(params.get("height"));
    if (method === "block_results") {
      assert.equal(height, 108);
      return { result: { results: { deliver_tx: [null, delivered] } } };
    }
    assert.equal(method, "block");
    searched.push(height);
    const txs = height === 108 ? [incomplete, signed] : [incomplete];
    return { result: { block: { header: { height, chain_id: NETWORK }, data: { txs: txs.map(raw => raw.toString("base64")) } } } };
  });
  const beforeMatch = await findResult(intent);
  assert.equal(beforeMatch.result, undefined);
  assert.deepEqual(searched, [100, 101, 102, 103, 104, 105]);
  assert.equal(beforeMatch.progress.nextHeight, 106);
  const recovered = await findResult({ ...intent, ...beforeMatch.progress });
  assert.deepEqual(recovered.result?.ref, { height: 108, hash: hashOf(signed) });
});

test("recovers a single V4 settlement after the Adena callback disappears", async t => {
  const intent = { start: 100, account, method: "ApproveAndSettle", args: ["7", "9"], realm: RECOVERY_REALM,
    action: "Final approval and settlement" };
  const altered = signedCall(account, RECOVERY_REALM, intent.method, ["7", "10"]);
  const wrongSigner = signedCall("g1" + "y".repeat(38), RECOVERY_REALM, intent.method, intent.args);
  const signed = signedCall(account, RECOVERY_REALM, intent.method, intent.args, [field(26, "1000000ugnot")]);
  const reads = [];
  mockRPC(t, (method, params) => {
    reads.push(method);
    if (method === "status") return { result: chainTip(101) };
    if (method === "tx") {
      assert.equal(params.get("hash"), "0x" + hashOf(altered));
      return { result: { height: "100", tx: altered.toString("base64"), tx_result: delivered } };
    }
    const height = Number(params.get("height"));
    if (method === "block_results") {
      assert.equal(height, 101);
      return { result: { results: { deliver_tx: [delivered] } } };
    }
    const txs = height === 100 ? [altered, wrongSigner] : [signed];
    return { result: { block: { header: { height, chain_id: NETWORK }, data: { txs: txs.map(raw => raw.toString("base64")) } } } };
  });

  const recovered = await findResult(intent);
  assert.deepEqual(recovered.result?.ref, { height: 101, hash: hashOf(signed) });
  assert.deepEqual(reads, ["status", "block", "block", "block_results"]);
  assert.equal((await findResult({ ...intent, hash: hashOf(altered) })).mismatch, true);
});
