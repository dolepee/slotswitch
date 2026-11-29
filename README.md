# SlotSwitch

SlotSwitch gives two independently operated mentor desks a shared roster. Each desk issues its own appointments, each affected team approves its exact move, and one settlement updates every affected booking. Both desks can inspect the same receipt or open their own view of the roster.

For the submission description, a short recording script and an independent trial protocol, see [the submission](docs/SUBMISSION.md), [demo guide](docs/DEMO.md) and [user trial](docs/USER_TRIAL.md). The published clinic examples are synthetic testnet rehearsals. They demonstrate working software and signed transactions; independent operational adoption has not been established.

## Try it

- Try the [Clinic #10 recovery replay](https://slotswitch.dolepee.com/example?scenario=clinic-10) without a wallet. Use the recorded availability from before settlement, compare zero pair matches with a four-team rotation, and open the matching Onyx receipt. Changes to availability stay in the browser. The [separate nine-request example](https://slotswitch.dolepee.com/example) compares swaps and rotations against a coordinator with permission to edit both calendars.
- Open [Clinic #10’s hosted Onyx receipt](https://slotswitch.dolepee.com/v4/clinic/10/proposal/1). Four teams used Adena to approve their exact moves after the clinic opened, with zero requests matched by pair swaps. One transaction reassigned their bookings and the other eight stayed unchanged. The receipt links the four transactions, shared recovery status, and both desk rosters.
- Paste the clinic link from a desk to see its confirmed roster. If you only have a number, select the clinic version shown by the desk. Open **Wallet setup** to connect Adena on Onyx, copy your public address for the testnet faucet, and confirm that test GNOT arrived. Sign with the account enrolled by your desk. Adena shows the exact fee and any storage deposit for the action before you approve.
- Follow **View on Gno** for the realm view. Its Actions tab exposes the contract methods directly.

## How to run a clinic

1. Desk A creates a draft with Desk B’s address, the clinic window, and the exchange cutoff. It enrolls each participant using a short public alias.
2. Desk B reviews and accepts that exact draft revision. Each desk then issues its own 15-minute appointments. A participant can hold one active appointment.
3. A holder previews a swap or rotation. Every participant sees what they give and receive before approving. V4 supports two to four teams, and submitting the exact proposal also approves the proposer’s move.
4. The remaining holders approve the proposal. V4 lets the final holder approve and settle together. Separate approval and settlement remain available, and a holder can withdraw approval before settlement.
5. Both desks use the updated roster. A settlement receipt preserves the previous holders, new holders, time, and block.

For a V4 clinic, open **Import roster** in Desk A’s draft. Paste or load a CSV with `alias,address` columns. Include `desk,start` columns to reuse the sheet after both desks accept the draft. Use `A` or `B` for the desk and `YYYY-MM-DD HH:MM` in WAT for the start time. Review the marked batch before signing. After acceptance, each desk opens **Import appointments** to issue its own marked rows. The app rereads the confirmed roster before submitting a batch and leaves out rows that already match. Manual entry is available for individual changes.

The realm rejects a proposal after its cutoff or if an affected booking has changed. Cutoffs use Onyx’s committed block time. V4 lets desks set a cutoff during the clinic and move only future appointments. Desks cancel only their own future appointments and sign the exact roster revision they reviewed. Canceled appointments remain readable in history and free an active appointment slot. Appointments retain their issuer and scheduled time when exchanged. Wallet addresses, aliases and bookings are public. Share meeting links separately.

## Recover a clinic schedule

Open **Recover schedule** from a confirmed clinic. Record which appointments each team can attend, or send an availability request and review the replies. Planning is saved in the organizer’s browser. V4 lets a desk export a handoff file and the receiving desk review and add its answers. Existing answers require explicit replacement. Availability replies and handoff files are unsigned, and anyone with a copy can read the selected times. Each team still reviews and approves its exact move on Onyx.

The V4 planner finds disjoint exchanges of two to four teams across up to 12 eligible bookings. It checks the proposed times against confirmed SlotSwitch bookings on the same realm, maximizes requests matched, and moves as few flexible teams as possible. It labels a calendar-read outage and pauses calculated results and sharing until checks return. The example preserves the original two- and three-team comparison. Review and settle each exchange separately.

The recovery workspace links availability, the plan, and approval tracking. Once a team opens an exact plan on Onyx, SlotSwitch tracks the confirmed proposal in that browser. The proposing team can copy the organizer handoff to another browser. The recipient opens it and selects **Track this exchange** to add the confirmed proposal to their workspace.

Both desks can share a recovery status link that reads the selected proposals and both rosters at the same committed block. It links to the receipt after settlement. The status and organizer handoff links carry only clinic and proposal numbers and the realm. Availability travels separately through the handoff file or reply link.

## Transfer between clinics

V3 and V4 support recovery and transfers. Each incoming team must enroll in its destination. After a clinic is accepted, either desk can request a new enrollment, and the other desk confirms the exact wallet and alias. A desk can publish an open appointment and assign it to an enrolled team.

- **Swap two bookings.** Both holders and both issuing desks approve the exact proposal. One transaction updates both rosters and creates a receipt.
- **Move into an open appointment.** The holder and both issuing desks approve. The original appointment becomes available in the same transaction.

V3 checks for overlapping 15-minute appointments across clinics for each issuing desk and team. If a team’s destination booking changes, its original proposal becomes stale even if the conflicting booking is later canceled. V2 supports booking swaps and its earlier receipts remain available. Each version has its own clinic and transfer IDs.

## Source and local development

The React and TypeScript frontend uses the injected Adena provider to sign and Onyx RPC to read confirmed state. Pending requests survive a reload of the same tab. If Adena’s response is interrupted, SlotSwitch checks committed blocks for the exact call or ordered batch. It can also verify a hash from Adena activity. The project’s realms are in `realm/`, `realm-v2/`, `realm-v3/`, and `realm-v4/`.

Use Node.js 22.18 or later. The commands below select the V4 realm used by the live app.

```sh
npm ci
npm test
VITE_SLOTSWITCH_V4=true npm run build
VITE_SLOTSWITCH_V4=true npm run dev
```

For a local signed integration run, use the [Gno v1.8.0-rc.1 release](https://github.com/gnolang/gno/releases/tag/v1.8.0-rc.1) and the source tree at commit `fc79041f4cd1a7b3ed4b316dc5ac14162eb78730`. Put `gnokey` and `gnodev` on the path, or point `SLOTSWITCH_GNOKEY` and `SLOTSWITCH_GNODEV` at release binaries. Replace the example `GNOROOT` path with the absolute path to that source checkout.

```sh
export GNOROOT=/absolute/path/to/gno
(cd realm && gno test -root-dir "$GNOROOT" .)
(cd realm-v2 && gno test -root-dir "$GNOROOT" .)
(cd realm-v3 && gno test -root-dir "$GNOROOT" .)
(cd realm-v4 && gno test -root-dir "$GNOROOT" .)
python3 scripts/local_sdk.py
python3 scripts/local_sdk_v4.py
```

The original signed harness targets V1 and covers desk acceptance, two-team and three-team exchanges, stale proposals, approval revocation, exclusive expiry, and receipt stability. The V4 harness targets the current application: two desk accounts, twelve bookings, four holder approvals, final `ApproveAndSettle`, eight unchanged bookings and the confirmed receipt. Both start a loopback Gno node with disposable accounts, remove their temporary signing keys and save reports in `.artifacts/` by default. Set `SLOTSWITCH_REPORT_DIR` to choose another report directory.

The release workflow runs the frontend tests and V4 production build, the V4 interpreter tests and the signed V4 lifecycle. It downloads the pinned release tools and verifies their checksums. Public RPC availability is kept separate from these local checks.

## Deployment

Build with `VITE_SLOTSWITCH_V4=true npm run build` and upload `dist/` to Cloudflare Pages. `public/_redirects` serves direct links. The app preserves the earlier versions’ roster and receipt URLs.

The original source matches [Onyx upload block 1,404,834](https://rpc.onyx.testnets.gno.land/block?height=1404834). The seven runtime files in `realm-v3/` match [Onyx upload block 1,458,368](https://rpc.onyx.testnets.gno.land/block?height=1458368), and `realm-v4/` matches [Onyx upload block 1,479,019](https://rpc.onyx.testnets.gno.land/block?height=1479019).

Run `npm run verify:hosted` to check the homepage's Clinic #10 against Onyx. It verifies the four exact signed calls, the proposal and receipt, the recorded availability's four-way result, and the twelve current bookings against the recorded baseline. The eight untouched bookings retain revision one. It does not claim a historical VM snapshot or independent users. Run `npm run verify:archive` for the separate nine-request example and earlier linked receipts, or `node scripts/verify-onyx.mjs` for the original replay. All three checks are read only and describe synthetic clinic appointments.

Built with [Gno](https://github.com/gnolang/gno), [Adena](https://adena.app/), [React](https://react.dev/) and [Vite](https://vite.dev/).
