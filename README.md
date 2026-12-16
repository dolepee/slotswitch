# SlotSwitch

**Start with [Booth Rescue practice](https://slotswitch.dolepee.com/booth-rescue/).** Veto Team B’s 10:30 route, run the permitted 10:55 fallback, and check which holder can request review. Try both vetoes to see both original appointments retained. The practice is an offline-capable simulation, not a signed transaction or admission to a booth.

**Start with the [signed Onyx clinic roster](https://onyx.testnets.gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/booth_rescue/slotswitch/v1:1).** No wallet is needed to read it. One more team booked; no existing team lost its booking.

**Verify the two separate Onyx rehearsals** in the [human-readable receipt library](https://slotswitch.dolepee.com/booth-rescue-proof.html) and [pinned source and proof guide](https://github.com/dolepee/slotswitch/blob/201e0400b48b3a003a38c2641eea91b315726551/docs/booth-rescue-proof.md):

- **Booking rescue (24 calls, earlier intake v1):** a veto preserved both confirmed bookings; the permitted fallback added a third while leaving the unused vacancy open. This run does not validate intake v2.
- **Review requests (separate 16-call intake v2 lifecycle):** after a consented swap the former holder was refused, the current holder could request review once, and cancellation preserved historical records while clearing the current claim. This is not proof of attendance, completion, or a mainnet rehearsal.

Intake has no separate time cutoff. Only the current holder of an active, confirmed revision can request review, once per revision. Cancellation ends eligibility without deleting history.

The [mainnet Booth Rescue core](https://gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/booth_rescue/slotswitch/v1) and [mainnet intake v2](https://gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/booth_rescue/intake/v2) are deployed package references, not evidence of a mainnet rehearsal. The booking behavior above is evidenced on Onyx.

SlotSwitch gives two independently operated mentor desks a shared roster. Each desk issues its own appointments, each affected team approves its exact move, and one settlement updates every affected booking. Both desks can inspect the same receipt or open their own view of the roster.

The published clinic examples use synthetic rosters and real Onyx transactions.

## Earlier clinic workflows

- Try **V5 Clinic #4** without a wallet. Edit the test teams’ recorded availability, compare zero pair matches with a four-team rotation, and see all 12 appointments before and after. Edits stay in your browser. [Open the recovery replay](https://slotswitch.dolepee.com/example?scenario=clinic-v5-4)
- Four test wallets used Adena to approve the exact moves after the clinic opened. The final approval confirmed all four replacements in one transaction. Eight other appointments stayed unchanged. [Read the four approvals without JavaScript](https://slotswitch.dolepee.com/clinic-4-proof/)
- Inspect the confirmed changes and each desk’s six appointments. [V5 receipt](https://slotswitch.dolepee.com/v5/clinic/4/proposal/1) · [Desk A roster](https://slotswitch.dolepee.com/v5/clinic/4?desk=a) · [Desk B roster](https://slotswitch.dolepee.com/v5/clinic/4?desk=b)
- Inspect [V5 clinic #1](https://slotswitch.dolepee.com/v5/clinic/1) and its [holder’s signed confirmation](https://rpc.onyx.testnets.gno.land/tx?hash=0x8049626CD2594432335E0667AB774B8F5BDF28531684BF6824AF0F5FC1D67DB8). Two desks initially assigned the same holder an overlapping time. The holder confirmed one appointment, and canceling the other assignment left that confirmation intact.
- Paste the clinic link from a desk to see its onchain roster. If you only have a number, select the clinic version shown by the desk. Open **Wallet setup** to connect Adena on Onyx, copy your public address for the testnet faucet, and confirm that test GNOT arrived. Sign with the account enrolled by your desk. Adena shows the exact fee and any storage deposit for the action before you approve.
- Follow **View on Gno** for the realm view. Its Actions tab exposes the contract methods directly.

Earlier examples are available for comparison. [V4 replay](https://slotswitch.dolepee.com/example?scenario=clinic-10) · [V4 verification notes](docs/RELEASE_REVIEW.md) · [Original nine-request example](https://slotswitch.dolepee.com/example) · [V5 signed SDK rehearsal](https://slotswitch.dolepee.com/v5/clinic/3/proposal/1)

## How to run a clinic

1. Desk A creates a draft with Desk B’s address, the clinic window, and the exchange cutoff. It enrolls each participant using a short public alias.
2. Desk B reviews and accepts that exact draft revision. Each desk then issues its own 15-minute appointments. A participant can hold one active appointment per clinic and can confirm it from the clinic page to reserve the time across V5 clinics.
3. A holder previews a swap or rotation. Every participant sees what they give and receive before approving. V4 and V5 support two to four teams, and submitting the exact proposal also approves the proposer’s move.
4. The remaining holders approve the proposal. V4 and V5 let the final holder approve and settle together. Separate approval and settlement remain available, and a holder can withdraw approval before settlement.
5. Both desks use the updated roster. A settlement receipt preserves the previous holders, new holders, time, and block.

For a V4 or V5 clinic, open **Import roster** in Desk A’s draft. Paste or load a CSV with `alias,address` columns. Include `desk,start` columns to reuse the sheet after both desks accept the draft. Use `A` or `B` for the desk and `YYYY-MM-DD HH:MM` in WAT for the start time. Review the marked batch before signing. After acceptance, each desk opens **Import appointments** to issue its own marked rows. The app rereads the onchain roster before submitting a batch and leaves out rows that already match. Manual entry is available for individual changes.

The realm rejects a proposal after its cutoff or if an affected booking has changed. Cutoffs use Onyx’s committed block time. V4 and V5 let desks set a cutoff during the clinic and move only future appointments. Desks cancel only their own future appointments and sign the exact appointment revision they reviewed. Canceled appointments remain readable in history and free an active appointment slot. Appointments retain their issuer and scheduled time when exchanged. Wallet addresses, aliases and bookings are public. Share meeting links separately.

## Recover a clinic schedule

Open **Recover schedule** from a confirmed clinic. Record which appointments each team can attend, or send an availability request and review the replies. Planning is saved in the organizer’s browser. V4 and V5 let a desk export a handoff file and the receiving desk review and add its answers. Existing answers require explicit replacement. Availability replies and handoff files are unsigned, and anyone with a copy can read the selected times. Each team still reviews and approves its exact move on Onyx.

The planner finds disjoint exchanges of two to four teams across up to 12 eligible bookings. It checks proposed times against the holder calendar for the clinic’s realm, maximizes requests matched, and moves as few flexible teams as possible. It labels a calendar-read outage and pauses calculated results and sharing until checks return. The example preserves the original two- and three-team comparison. Review and settle each exchange separately.

The recovery workspace links availability, the plan, and approval tracking. Send the proposal invite to the team named on the plan. That team opens the proposal and shares its confirmed approval link with the other teams. The opener can copy the organizer handoff to another browser. The recipient selects **Track this exchange** to add the confirmed proposal to their workspace.

Both desks can share a recovery status link that reads the selected proposals and both rosters from one Onyx response. It shows the chain time of that read and links to the receipt after settlement. The status and organizer handoff links carry only clinic and proposal numbers and the realm. Availability travels separately through the handoff file or reply link.

V5 separates a desk’s assignment from a team’s cross-clinic calendar commitment. The assigned holder opens the clinic, connects the enrolled wallet, and chooses **Confirm appointment** to reserve that exact time across V5 clinics. Settlement also reserves the exact times each affected team approved. An unrelated desk assignment alone cannot reserve a team’s time across V5 clinics. V4 continues to use desk-issued appointments in its own cross-clinic checks. Each realm version keeps separate rosters, calendars and receipts.

## Transfer between clinics

V3 through V5 support recovery and transfers. Each incoming team must enroll in its destination. After a clinic is accepted, either desk can request a new enrollment, and the other desk confirms the exact wallet and alias. A desk can publish an open appointment and assign it to an enrolled team.

- **Swap two bookings.** Both holders and both issuing desks approve the exact proposal. One transaction updates both rosters and creates a receipt.
- **Move into an open appointment.** The holder and both issuing desks approve. The original appointment becomes available in the same transaction.

V3 checks for overlapping 15-minute appointments across clinics for each issuing desk and team. If a team’s destination booking changes, its original proposal becomes stale even if the conflicting booking is later canceled. V2 supports booking swaps and its earlier receipts remain available. Each version has its own clinic and transfer IDs.

## Source and local development

The React and TypeScript frontend uses the injected Adena provider to sign and Onyx RPC to read confirmed state. Pending requests survive a reload of the same tab. If Adena’s response is interrupted, SlotSwitch checks committed blocks for the exact call or ordered batch. It can also verify a hash from Adena activity. The project’s realms are in `realm/`, `realm-v2/`, `realm-v3/`, `realm-v4/`, and `realm-v5/`.

Use Node.js 22.18 or later. The commands below select the V5 realm used by the live app for new clinics.

```sh
npm ci
npm test
VITE_SLOTSWITCH_V5=true npm run build
VITE_SLOTSWITCH_V5=true npm run dev
```

For a local signed integration run, use the [Gno v1.8.0-rc.1 release](https://github.com/gnolang/gno/releases/tag/v1.8.0-rc.1) and the source tree at commit `fc79041f4cd1a7b3ed4b316dc5ac14162eb78730`. Put `gnokey` and `gnodev` on the path, or point `SLOTSWITCH_GNOKEY` and `SLOTSWITCH_GNODEV` at release binaries. Replace the example `GNOROOT` path with the absolute path to that source checkout.

```sh
export GNOROOT=/absolute/path/to/gno
(cd realm && gno test -root-dir "$GNOROOT" .)
(cd realm-v2 && gno test -root-dir "$GNOROOT" .)
(cd realm-v3 && gno test -root-dir "$GNOROOT" .)
(cd realm-v4 && gno test -root-dir "$GNOROOT" .)
(cd realm-v5 && gno test -root-dir "$GNOROOT" .)
python3 scripts/local_sdk.py
python3 scripts/local_sdk_v4.py
```

The original signed harness targets V1 and covers desk acceptance, two-team and three-team exchanges, stale proposals, approval revocation, exclusive expiry, and receipt stability. The V4 harness covers two desk accounts, twelve bookings, four holder approvals, final `ApproveAndSettle`, eight unchanged bookings and the confirmed receipt. Both start a loopback Gno node with disposable accounts, remove their temporary signing keys and save reports in `.artifacts/` by default. Set `SLOTSWITCH_REPORT_DIR` to choose another report directory.

The release workflow runs the frontend tests and both production builds, the V4 and V5 interpreter tests, and the signed V4 lifecycle. A separate Booth Rescue job runs the seven local Gno fixtures using the pinned [Gno v1.9.0 release](https://github.com/gnolang/gno/releases/tag/v1.9.0), a verified Linux binary and its matching source revision. With that toolchain available locally, set `GNOROOT` to the v1.9.0 source checkout and run `(cd booth-rescue && gno test -v ./packages/...)`. Public RPC availability is kept separate from these local checks.

## Deployment

Build with `VITE_SLOTSWITCH_V5=true npm run build` to open new clinics in V5, or `VITE_SLOTSWITCH_V4=true npm run build` to open new clinics in V4. The selected realm must be active on Onyx before publishing its build. Build output contains the static practice at `dist/booth-rescue/index.html` and proof at `dist/booth-rescue-proof.html`; Vite copies the practice script, stylesheet, font, icon, and shared stylesheet from `public/`. Their [source SHA-256 manifest](docs/booth-rescue-static-assets.sha256) pins the packaged Booth Rescue source bytes. Once built, run `npm run preview` and open `/booth-rescue/` and `/booth-rescue-proof.html`. Neither requires a wallet.

The V5 build reproduces these website sources and the reviewed homepage entry. Hosting configuration, historical immutable asset retention, onchain deployments, and other separately maintained pages are not reproduced by `npm run build`. The V5 build retains the older clinic and transfer routes and the distinct Clinic #4 proof.

The original source matches [Onyx upload block 1,404,834](https://rpc.onyx.testnets.gno.land/block?height=1404834). The runtime files in `realm-v3/`, `realm-v4/`, and `realm-v5/` match upload blocks [1,458,368](https://rpc.onyx.testnets.gno.land/block?height=1458368), [1,479,019](https://rpc.onyx.testnets.gno.land/block?height=1479019), and [1,492,950](https://rpc.onyx.testnets.gno.land/block?height=1492950), respectively. The [V5 realm](https://onyx.testnets.gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/slotswitch/v5) exposes the current source and actions.

Run `npm run verify:onyx` to verify the featured V5 recovery and the earlier examples. The verifier checks both original issuing batches, the four signed approvals, the receipt, the current roster, and the four holder-confirmed V5 replacements. The planning comparison uses recorded availability. Run `node scripts/verify-onyx.mjs` for the original replay. Both checks are read only and describe synthetic clinic appointments.

Built with [Gno](https://github.com/gnolang/gno), [Adena](https://adena.app/), [React](https://react.dev/) and [Vite](https://vite.dev/).

### Verify a recovery

Try the organiser practice from the home page or public recovery example. It simulates four separate approvals and does not connect a wallet or change bookings.

- `npm run verify:plan -- 4 1` checks the public Onyx settlement against the current roster. Later changes can make the live roster differ from that historical receipt.
- `npm run verify:availability` independently checks the committed Clinic 4 replay inputs and the saved allocation without querying Onyx. It maximizes requests moved, then minimizes helpers, and accepts any equally good valid allocation. This is not proof of live or historical availability on chain.
