import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { NETWORK, REALM, readClinic, readProposal, readReceipt, rpc } from "../src/chain.ts";

const evidence = JSON.parse(await readFile(new URL("../public/evidence.json", import.meta.url), "utf8"));
assert.equal(evidence.chain, NETWORK);
assert.equal(evidence.realm, REALM);
assert.equal(evidence.synthetic, true);

function lengthPrefix(bytes) {
  const prefix = [];
  let length = bytes.length;
  while (length >= 128) {
    prefix.push((length & 127) | 128);
    length >>>= 7;
  }
  return Buffer.concat([Buffer.from([...prefix, length]), bytes]);
}

async function committed({ height, hash }, expectedMethod, expectedRefusal) {
  const result = await rpc("tx", { hash: "0x" + hash });
  assert.equal(Number(result.height), height);
  const raw = Buffer.from(result.tx, "base64");
  assert.equal(createHash("sha256").update(raw).digest("hex").toUpperCase(), hash);
  assert.ok(raw.includes(Buffer.from(REALM)), "Wrong realm in committed message");
  assert.ok(raw.includes(Buffer.from(expectedMethod)), "Wrong committed message");
  const delivery = result.tx_result.ResponseBase;
  if (expectedRefusal) {
    assert.ok(delivery.Error, "The refused transaction succeeded");
    assert.match(delivery.Log, new RegExp(expectedRefusal));
  } else {
    assert.equal(delivery.Error, null);
  }
  return raw;
}

const upload = await committed(evidence.packageSource, "/vm.m_addpkg");
for (const [filename, expected] of Object.entries(evidence.packageSource.sha256)) {
  assert.ok(["clinic.gno", "views.gno", "gnomod.toml"].includes(filename));
  const source = await readFile(new URL("../realm/" + filename, import.meta.url));
  assert.equal(createHash("sha256").update(source).digest("hex"), expected);
  const field = Buffer.concat([Buffer.from([10]), lengthPrefix(Buffer.from(filename)), Buffer.from([18]), lengthPrefix(source)]);
  assert.ok(upload.includes(field), "Committed source differs for " + filename);
}
await committed(evidence.activation, "/vm.m_enable_pkg");

for (const [index, exchange] of [evidence.pair, evidence.rotation].entries()) {
  const clinic = await readClinic(exchange.clinic);
  const deskAccept = await committed(evidence.deskAcceptances[index], "Accept");
  assert.ok(clinic.accepted && clinic.issuers.length === 2 && clinic.issuers[0] !== clinic.issuers[1]);
  assert.ok(deskAccept.includes(Buffer.from(clinic.issuers[1])));
  const proposal = await readProposal(exchange.clinic, exchange.proposal);
  assert.equal(proposal.state, "settled");
  const moved = exchange.approvals.length;
  assert.equal(proposal.moves.length, moved);
  for (const [position, approval] of exchange.approvals.entries()) {
    const vote = await committed(approval, "Approve");
    assert.ok(proposal.moves[position].approved);
    assert.ok(vote.includes(Buffer.from(proposal.moves[position].holder)));
    assert.ok(approval.height < exchange.settlement.height);
  }
  await committed(exchange.settlement, "Settle");
  const receipt = await readReceipt(exchange.clinic, exchange.proposal);
  assert.equal(receipt.height, exchange.settlement.height);
  assert.deepEqual(receipt.before, exchange.before.slice(0, moved));
  assert.deepEqual(receipt.after, exchange.after.slice(0, moved));
  assert.deepEqual(exchange.before.slice(moved), exchange.after.slice(moved));
  await committed(exchange.refusal, "Settle", exchange.refusal.reason);
}

console.log("Onyx source, activation, desk acceptances, holder approvals, settlements, receipts and both refusal results verified.");
