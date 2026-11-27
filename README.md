# SlotSwitch

SlotSwitch helps two independently operated mentor desks share one roster. Teams can exchange two appointments or rotate three when a direct swap cannot satisfy everyone. Each holder approves the exact proposed change. A single Gno transaction updates all affected bookings, and both desks can inspect the same receipt.

## Try it

- Open the [SlotSwitch app](https://slotswitch.dolepee.com/) and choose **Replay** for a wallet-free walkthrough.
- Open a clinic by number to see its current roster. For signing, use [Adena](https://adena.app/) on Onyx `onyx-1` and an account enrolled by a desk.
- Follow **View on Gno** for the realm view. Its Actions tab exposes the contract methods directly.

## How to run a clinic

1. Desk A creates a draft with Desk B’s address, the clinic window, and the exchange cutoff. It enrolls each participant using a short public alias.
2. Desk B reviews and accepts that exact draft revision. Each desk then issues its own 15-minute appointments. A participant can hold one active appointment.
3. A holder chooses the requested appointment and, for a rotation, a third team’s appointment. Every participant can see what they give and receive before approving.
4. Each affected holder approves the same proposal. Any of them can settle once every approval is confirmed. A holder can withdraw approval before settlement, and the proposer can withdraw the proposal.
5. Both desks use the updated roster. A settlement receipt preserves the previous holders, new holders, time, and block.

The realm rejects a proposal after its cutoff or if an affected booking has changed. The cutoff uses Onyx’s committed block time. A desk can cancel its own active bookings, which invalidates any proposals referencing those bookings. Appointments retain their issuer and scheduled time when exchanged. The organizer serves the appointments. Wallet addresses, aliases and bookings are public, so use aliases and share meeting links separately.

## Recover a clinic schedule

Open **Recover schedule** from a confirmed clinic. Record which appointments each team can attend, or send an availability request and import its replies. Planning is saved in the organizer’s browser. Shared links carry only the specified request, response or suggested exchange. Each team still reviews and approves its exact move on Onyx.

The planner finds a set of disjoint two- and three-team exchanges for up to 12 teams. It maximizes requests matched, then moves as few flexible teams as possible. It shows the best result using pairs alone and identifies requests that still need a time. Review and settle each exchange separately. Changes to confirmed bookings invalidate old proposal links and recompute suggestions from current state.

## Transfer between clinics

The versioned realm in `realm-v2/` runs separate clinic rosters for cross-clinic transfers. Create two accepted transfer clinics and enroll each incoming team in its destination clinic. A holder can propose swapping two active bookings across separately issuing desks. Both holders and both issuing desks must approve that exact proposal. One transaction settles both moves and writes a receipt for both clinics. The receiving team must have no other active booking in its destination clinic. Clinic IDs from the original realm stay in the original realm.

## Source and local development

The React and TypeScript frontend calls the Gno realm through the injected Adena provider and reads confirmed state through Onyx RPC. No application server or private keys are required. `realm/clinic.gno` handles issuer permissions, slot revisions, consent and settlement. `realm/views.gno` exposes typed reads and the gnoweb render pages.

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
python3 scripts/local_sdk.py
```

The signed harness runs a loopback Gno node and creates disposable accounts. Its report defaults to `.artifacts/`. It covers the independent desk acceptance, two-team and three-team exchanges, stale proposals, approval revocation, exclusive expiry, and receipt stability.

## Deployment

Build with `npm run build` and directly upload `dist/` to Cloudflare Pages. `public/_redirects` serves direct app routes such as `/clinic/2`. The site uses the Onyx transport in `src/chain.ts`. An environment with the original realm activated can release recovery while the versioned realm is under review by building with `VITE_TRANSFERS_ENABLED=false`.

The source was uploaded to [the SlotSwitch realm](https://onyx.testnets.gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/slotswitch). This repository’s `clinic.gno`, `views.gno` and `gnomod.toml` match the bytes in [Onyx upload block 1,404,834](https://rpc.onyx.testnets.gno.land/block?height=1404834). The [wallet-free replay](https://slotswitch.dolepee.com/demo) uses synthetic clinic appointments backed by committed Onyx transactions. Run `node scripts/verify-onyx.mjs` to check the replay data against Onyx.

Built with [Gno](https://github.com/gnolang/gno), [Adena](https://adena.app/), [React](https://react.dev/) and [Vite](https://vite.dev/).
