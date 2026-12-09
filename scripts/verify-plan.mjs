// General verifier for a settled plan: reads Onyx, recomputes the rotation from the
// receipt itself, and checks it against the live roster. Exits non-zero on any mismatch.
//
//   npm run verify:plan -- <clinicId> <planId>
//
// Optional: --expect <file.json> with [{ "id": 1, "holder": "g1..." }] to compare an
// independently computed allocation against what the chain settled.

import { readFile } from "node:fs/promises";
import { CONSENT_REALM, readClinic, readProposal, readReceipt, readRoster } from "../src/chain.ts";
import { checkReceipt, compareAllocation } from "../src/planCheck.ts";

const [clinicArg, planArg, flag, expectFile, ...extra] = process.argv.slice(2);
const clinic = Number(clinicArg), plan = Number(planArg);
if (!Number.isSafeInteger(clinic) || clinic < 1 || !Number.isSafeInteger(plan) || plan < 1 || extra.length || (flag !== undefined && (flag !== "--expect" || !expectFile || expectFile.startsWith("--")))) {
  console.error("usage: npm run verify:plan -- <clinicId> <planId> [--expect file.json]");
  process.exit(2);
}

const realm = process.env.SLOTSWITCH_REALM ?? CONSENT_REALM;
const [clinicState, proposal, receipt, roster] = await Promise.all([
  readClinic(clinic, realm), readProposal(clinic, plan, realm), readReceipt(clinic, plan, realm), readRoster(clinic, realm),
]);

console.log(`clinic #${clinic} · plan #${plan} · ${clinicState.issuers.length} desks · ${roster.length} bookings`);
const check = checkReceipt(roster, receipt, proposal);
if (clinicState.id !== clinic || receipt.clinic !== clinic || receipt.proposal !== plan) check.errors.push("chain response identity differs from the requested clinic and plan");
check.ok = !check.errors.length;
if (expectFile) {
  const expected = JSON.parse(await readFile(expectFile, "utf8"));
  const compared = compareAllocation(expected, receipt);
  check.errors.push(...compared.errors);
  check.ok = check.errors.length === 0;
}

if (!check.ok) {
  for (const error of check.errors) console.error("FAIL " + error);
  process.exit(1);
}
const moved = new Set(receipt.before.map(s => s.id));
console.log(`PASS ${receipt.after.length} moved, ${roster.length - moved.size} other bookings in current roster; moved bookings and approvals match the receipt.`);
