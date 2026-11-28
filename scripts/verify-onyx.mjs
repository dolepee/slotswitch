import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { NETWORK, REALM, readClinic, readProposal, readReceipt, readRoster, rpc as onyxRPC } from "../src/chain.ts";

async function retryRead(read) {
  try {
    return await read();
  } catch (error) {
    if (error?.name !== "TimeoutError" && error?.message !== "fetch failed" &&
        !/^Onyx RPC returned HTTP (429|5\d\d)\.$/.test(error?.message ?? "")) throw error;
    return read();
  }
}

const rpc = (method, params) => retryRead(() => onyxRPC(method, params));

const evidence = JSON.parse(await readFile(new URL("../public/evidence.json", import.meta.url), "utf8"));
assert.equal(evidence.chain, NETWORK);
assert.equal(evidence.realm, REALM);
assert.equal(evidence.synthetic, true);
const { node_info } = await rpc("status");
assert.equal(node_info.network, NETWORK);

function lengthPrefix(bytes) {
  const prefix = [];
  let length = bytes.length;
  while (length >= 128) {
    prefix.push((length & 127) | 128);
    length >>>= 7;
  }
  return Buffer.concat([Buffer.from([...prefix, length]), bytes]);
}

const rawHash = raw => createHash("sha256").update(raw).digest("hex").toUpperCase();

function field(number, value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(String(value));
  return Buffer.concat([Buffer.from([number * 8 + 2]), lengthPrefix(bytes)]);
}

function isCall(raw, holder, method, args) {
  const call = Buffer.concat([field(1, holder), field(4, REALM), field(5, method), ...args.map(arg => field(6, arg))]);
  const message = field(1, Buffer.concat([field(1, "/vm.m_call"), field(2, call)]));
  return raw.length > message.length && raw[message.length] !== 10 && raw.subarray(0, message.length).equals(message);
}

async function queryCommit(height, hash, requireBlock) {
  if (!requireBlock) {
    const indexed = await rpc("tx", { hash: "0x" + hash }).catch(() => null);
    if (indexed) return indexed;
  }

  const [{ block }, { results }] = await Promise.all([rpc("block", { height }), rpc("block_results", { height })]);
  assert.equal(block.header.chain_id, NETWORK);
  assert.equal(Number(block.header.height), height);
  const txs = block.data.txs ?? [];
  const index = txs.findIndex(tx => rawHash(Buffer.from(tx, "base64")) === hash);
  assert.ok(index >= 0, `Transaction ${hash} is missing from committed block ${height}.`);
  return { height, tx: txs[index], tx_result: results.deliver_tx[index] };
}

async function committed({ height, hash }, expectedMethod, expectedRefusal) {
  assert.ok(Number.isSafeInteger(height) && height > 0);
  assert.match(hash, /^[0-9A-F]{64}$/);
  const result = await queryCommit(height, hash, expectedRefusal !== undefined);
  assert.equal(Number(result.height), height);
  const raw = Buffer.from(result.tx, "base64");
  assert.equal(rawHash(raw), hash);
  assert.ok(raw.includes(Buffer.from(REALM)), "Wrong realm in committed message");
  assert.ok(raw.includes(Buffer.from(expectedMethod)), "Wrong committed message");
  const delivery = result.tx_result.ResponseBase;
  if (expectedRefusal) {
    assert.ok(delivery.Error, "The refused transaction succeeded");
    assert.ok(delivery.Log.includes(expectedRefusal), `Expected refusal: ${expectedRefusal}`);
  } else {
    assert.equal(delivery.Error, null);
  }
  return raw;
}

const upload = await committed(evidence.packageSource, "/vm.m_addpkg");
assert.deepEqual(Object.keys(evidence.packageSource.sha256).sort(), ["clinic.gno", "gnomod.toml", "views.gno"]);
for (const [filename, expected] of Object.entries(evidence.packageSource.sha256)) {
  const source = await readFile(new URL("../realm/" + filename, import.meta.url));
  assert.equal(createHash("sha256").update(source).digest("hex"), expected);
  const field = Buffer.concat([Buffer.from([10]), lengthPrefix(Buffer.from(filename)), Buffer.from([18]), lengthPrefix(source)]);
  assert.ok(upload.includes(field), "Committed source differs for " + filename);
}
await committed(evidence.activation, "/vm.m_enable_pkg");

async function verifyRefusal(exchange, proposal, reason, holders = exchange.before) {
  const { refusal } = exchange;
  assert.equal(refusal.proposal, proposal);
  assert.equal(refusal.reason, reason);
  const attempt = await committed(refusal, "Settle", reason);
  assert.ok(holders.some(slot => isCall(attempt, slot.holder, "Settle", [exchange.clinic, proposal])));
}

async function verifyApprovals(exchange, proposalID, holders, approvals) {
  assert.equal(approvals.length, holders.length);
  assert.equal(new Set(approvals.map(approval => approval.alias)).size, approvals.length);
  await Promise.all(approvals.map(async approval => {
    const slot = holders.find(candidate => candidate.alias === approval.alias);
    assert.ok(slot, `Unknown holder alias ${approval.alias}`);
    assert.ok(approval.height < exchange.settlement.height);
    const vote = await committed(approval, "Approve");
    assert.ok(isCall(vote, slot.holder, "Approve", [exchange.clinic, proposalID, true]));
  }));
}

for (const [index, exchange] of [evidence.pair, evidence.rotation].entries()) {
  const [clinic, deskAccept, proposal, receipt, roster, settle] = await Promise.all([
    retryRead(() => readClinic(exchange.clinic)), committed(evidence.deskAcceptances[index], "Accept"),
    retryRead(() => readProposal(exchange.clinic, exchange.proposal)), retryRead(() => readReceipt(exchange.clinic, exchange.proposal)),
    retryRead(() => readRoster(exchange.clinic)), committed(exchange.settlement, "Settle"),
  ]);
  assert.ok(clinic.accepted && clinic.issuers.length === 2 && clinic.issuers[0] !== clinic.issuers[1]);
  assert.ok(isCall(deskAccept, clinic.issuers[1], "Accept", [clinic.id, clinic.revision]));
  assert.deepEqual([proposal.clinic, proposal.id, proposal.state], [exchange.clinic, exchange.proposal, "settled"]);
  const moved = index + 2;
  assert.equal(proposal.moves.length, moved);
  assert.ok(proposal.moves.every(move => move.approved));
  await verifyApprovals(exchange, proposal.id, receipt.before, exchange.approvals);
  assert.ok(proposal.moves.some(move => isCall(settle, move.holder, "Settle", [exchange.clinic, exchange.proposal])));
  assert.equal(receipt.height, exchange.settlement.height);
  assert.deepEqual(receipt.before, exchange.before.slice(0, moved));
  assert.deepEqual(receipt.after, exchange.after.slice(0, moved));
  assert.deepEqual(exchange.before.slice(moved), exchange.after.slice(moved));
  assert.deepEqual(roster, exchange.after);
  if (index === 1) {
    assert.ok(exchange.refusal, "The rotation requires a committed stale refusal.");
    const competingID = exchange.refusal.proposal;
    assert.notEqual(competingID, exchange.proposal);
    assert.ok(exchange.refusal.height > exchange.settlement.height);
    const approvedAliases = new Set(exchange.competingApprovals.map(approval => approval.alias));
    const competingHolders = exchange.before.filter(slot => approvedAliases.has(slot.alias));
    assert.equal(competingHolders.length, 2);
    await Promise.all([
      verifyApprovals(exchange, competingID, competingHolders, exchange.competingApprovals),
      verifyRefusal(exchange, competingID, "proposal is stale", competingHolders),
    ]);
    const current = await retryRead(() => readProposal(exchange.clinic, competingID)).catch(() => null);
    console.log(`Competing proposal ${competingID} was refused as stale in block ${exchange.refusal.height}. Its current status is ${current?.state ?? "unavailable"}.`);
  } else if (exchange.refusal) {
    assert.ok(exchange.refusal.height < exchange.settlement.height);
    await verifyRefusal(exchange, exchange.proposal, "all holders must approve");
  }
}

console.log("Onyx source, activation, desk acceptances, holder approvals, settlements, receipts, current fixture rosters and stale refusal verified.");
