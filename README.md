# SlotSwitch

SlotSwitch helps two independently operated mentor desks share one roster. Teams can exchange two appointments or rotate three when a direct swap cannot satisfy everyone. Each holder approves the exact proposed change. A single Gno transaction updates all affected bookings, and both desks can inspect the same receipt.

## Try it

- Try the [interactive recovery example](https://slotswitch.dolepee.com/example). Change one team’s availability, compare pairs with rotations, and open the receipts from the original Onyx exercise.
- Paste the clinic link from a desk to see its confirmed roster. If you only have a number, select the clinic version shown by the desk. For signing, use [Adena](https://adena.app/) on Onyx `onyx-1` and an account enrolled by a desk.
- Follow **View on Gno** for the realm view. Its Actions tab exposes the contract methods directly.

## How to run a clinic

1. Desk A creates a draft with Desk B’s address, the clinic window, and the exchange cutoff. It enrolls each participant using a short public alias.
2. Desk B reviews and accepts that exact draft revision. Each desk then issues its own 15-minute appointments. A participant can hold one active appointment.
3. A holder chooses the requested appointment and, for a rotation, a third team’s appointment. Every participant can see what they give and receive before approving.
4. Each affected holder approves the same proposal. Any of them can settle once every approval is confirmed. A holder can withdraw approval before settlement, and the proposer can withdraw the proposal.
5. Both desks use the updated roster. A settlement receipt preserves the previous holders, new holders, time, and block.

The realm rejects a proposal after its cutoff or if an affected booking has changed. Cutoffs use Onyx’s committed block time. In V3, desks cancel only their own future appointments and sign the exact roster revision they reviewed. Canceled appointments remain readable in history and free an active appointment slot. Appointments retain their issuer and scheduled time when exchanged. Wallet addresses, aliases and bookings are public. Share meeting links separately.

## Recover a clinic schedule

Open **Recover schedule** from a confirmed clinic. Record which appointments each team can attend, or send an availability request and review the replies. Planning is saved in the organizer’s browser. Replies are unsigned, and the organizer reviews the old and new choices before replacing a saved answer. Anyone with a reply link can read the selected times. Each team still reviews and approves its exact move on Onyx.

The planner finds a set of disjoint two- and three-team exchanges for up to 12 teams. It maximizes requests matched, then moves as few flexible teams as possible. It shows the best result using pairs alone and identifies requests that still need a time. Review and settle each exchange separately. Changes to confirmed bookings invalidate old proposal links and recompute suggestions from current state.

## Transfer between clinics

V3 supports both recovery and transfers. Each incoming team must enroll in its destination. After a clinic is accepted, either desk can request a new enrollment, and the other desk confirms the exact wallet and alias. A desk can publish an open appointment and assign it to an enrolled team.

- **Swap two bookings.** Both holders and both issuing desks approve the exact proposal. One transaction updates both rosters and creates a receipt.
- **Move into an open appointment.** The holder and both issuing desks approve. The original appointment becomes available in the same transaction.

V3 checks for overlapping 15-minute appointments across clinics for each issuing desk and team. If a team’s destination booking changes, its original proposal becomes stale even if the conflicting booking is later canceled. V2 supports booking swaps and its earlier receipts remain available. Each version has its own clinic and transfer IDs.

## Source and local development

The React and TypeScript frontend uses the injected Adena provider to sign and Onyx RPC to read confirmed state. Pending requests survive a reload of the same tab. If the wallet response is interrupted, the recovery form can check a hash from Adena against the exact signed call. The project’s realms are in `realm/`, `realm-v2/` and `realm-v3/`.

```sh
npm ci
npm test
npm run build
npm run dev
```

For a local signed integration run, use the [Gno v1.8.0-rc.1 release](https://github.com/gnolang/gno/releases/tag/v1.8.0-rc.1) and the source tree at commit `fc79041f4cd1a7b3ed4b316dc5ac14162eb78730`. Put `gnokey` and `gnodev` on the path, or point `SLOTSWITCH_GNOKEY` and `SLOTSWITCH_GNODEV` at release binaries. Use an absolute source path for `GNOROOT`.

```sh
(cd realm && gno test -root-dir "$GNOROOT" .)
(cd realm-v2 && gno test -root-dir "$GNOROOT" .)
(cd realm-v3 && gno test -root-dir "$GNOROOT" .)
python3 scripts/local_sdk.py
```

The signed harness runs a loopback Gno node and creates disposable accounts. Its report defaults to `.artifacts/`. It covers the independent desk acceptance, two-team and three-team exchanges, stale proposals, approval revocation, exclusive expiry, and receipt stability.

## Deployment

Build with `npm run build` and upload `dist/` to Cloudflare Pages. `public/_redirects` serves direct links. Set `VITE_SLOTSWITCH_V3=true` for an environment with the V3 realm active and verified. New clinics then default to V3, and the site opens V1 and V2 rosters and receipts as historical records.

The source was uploaded to [the SlotSwitch realm](https://onyx.testnets.gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/slotswitch). This repository’s `clinic.gno`, `views.gno` and `gnomod.toml` match the bytes in [Onyx upload block 1,404,834](https://rpc.onyx.testnets.gno.land/block?height=1404834). The [wallet-free replay](https://slotswitch.dolepee.com/demo) uses synthetic clinic appointments backed by committed Onyx transactions. Run `node scripts/verify-onyx.mjs` to check the replay data against Onyx.

Built with [Gno](https://github.com/gnolang/gno), [Adena](https://adena.app/), [React](https://react.dev/) and [Vite](https://vite.dev/).
