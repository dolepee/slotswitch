# Booth Rescue on Onyx

SlotSwitch coordinates a clinic shared by two desks. A team’s booking can move only along a permitted route. The independent intake package records a **review request for one confirmed booking revision**. It does not certify physical admission, completion, or attendance. Everything described here is fictional testnet evidence, not mainnet.

[Read the signed final Onyx clinic roster](https://onyx.testnets.gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/booth_rescue/slotswitch/v1:1). The separate native receipts below show the veto and permitted fallback. [Mainnet core](https://gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/booth_rescue/slotswitch/v1) and [mainnet intake v2](https://gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/booth_rescue/intake/v2) are deployments only.

## Source and tests

The clean package manifests and production `.gno` sources are in [booth-rescue/packages](../booth-rescue/packages). The modules use the original deployer’s namespace: core `slotswitch/v1` and patched `intake/v2`. The seven `*_filetest.gno` cases are test fixtures only; do not ship them in package uploads. With a Gno toolchain compatible with the deployed Gno 0.9 modules, run `cd booth-rescue && gno test -v ./packages/...`. The v2 fixtures use v2 imports while keeping the same core. The extra local regression verifies that after a swap and cancellation the same desk can reissue the same time to the canceled holder as a new booking; it is local VM evidence, not part of the Onyx receipt series.

## Failure coverage at a glance

| Case | Evidence |
| --- | --- |
| Stale calendar | [Planner refuses stale or missing calendars](../tests/recovery-question.test.mjs); this is a browser-side planning test, not a native receipt. |
| Revision drift | [Planner keeps current revisions](../tests/recovery.test.mjs); the intake lifecycle below separately records the effect of a real signed replacement. |
| Double claim | [Duplicate request refused](../booth-rescue/packages/intake/intake_revision_4_filetest.gno) and Onyx block 1,904,239 below. |
| Old holder refused | [Former holder refused](../booth-rescue/packages/intake/intake_revision_3_filetest.gno) and Onyx block 1,904,210 below. |
| Cancellation and reissue | [Local Gno regression](../booth-rescue/packages/intake/swap_cancel_reissue_filetest.gno); the signed v2 run also checks cancellation, not reissue. |
| Missing consent | [Practice covers both vetoes](../tests/booth-rescue-static.test.mjs); Onyx block 1,903,483 below records one veto preserving the two bookings. |

## Current check-in lifecycle: 16 calls with intake v2

- [Patched intake v2 deployed, block 1,904,097](https://rpc.latest.testnets.gno.land/tx?hash=0xb27651b731b57cfdf1263e0feede91a4bb2b4dab4a2157dce3291090006fc3d5)
- [First holder claim accepted, block 1,904,162](https://rpc.latest.testnets.gno.land/tx?hash=0x0571a746fec085b391ab14f43f5a151ecb0629bd89dfaef449f68461d4222c28)
- [Replacement booking settled, block 1,904,208](https://rpc.latest.testnets.gno.land/tx?hash=0x3a51579ce2f9127a493621b406110687b8fb13ccafd55ad949a2ba122d535efb)
- [Former holder refused after replacement, block 1,904,210](https://rpc.latest.testnets.gno.land/tx?hash=0x0f578986e93bf080c8eb88638d28b50e09065ed792048600d4a8d23793a57dd0)
- [Replacement holder claim accepted, block 1,904,212](https://rpc.latest.testnets.gno.land/tx?hash=0x850e6730af1b8cd8f1509ac38dada48a8c80016db340dacf81c87080bf09d932)
- [Duplicate claim refused, block 1,904,239](https://rpc.latest.testnets.gno.land/tx?hash=0xffce1d4a0ab0360ef5df72f3de9385629fd07880541c64da627352262b42ff62)
- [Booking canceled, block 1,904,241](https://rpc.latest.testnets.gno.land/tx?hash=0x643a65b11ae3ec4f7276527a6a071506b7510b410c3f9570d77e54bdc0403e61)
- [Canceled holder refused, block 1,904,243](https://rpc.latest.testnets.gno.land/tx?hash=0xa2731931346a17592ed9a3abba59420306af7f2f699b4ba74eb14112271de1cd)

A former holder cannot claim the replacement revision. The authorized replacement can submit one review request; a duplicate and the canceled holder were refused. Cancellation left slot 1 inactive at revision 3 with no current claim. Revisions 1 and 2 remained available as history.

## Separate booking rehearsal: 24 calls with intake v1

- [Veto preserved both bookings, block 1,903,483](https://rpc.latest.testnets.gno.land/tx?hash=0xa7d684edd10b48d637062341c063872d8f268b5b97869bf35744452b06b77329)
- [Rescue added a third booking, block 1,903,485](https://rpc.latest.testnets.gno.land/tx?hash=0x20626eb2ef50f96085c3dc0b164d2d726fabacfbef9b7297bf3d0a9a2213f2a3)
- [Former holder refused, block 1,903,487](https://rpc.latest.testnets.gno.land/tx?hash=0x591da15a71312c450885c57ddf7d64c1f041d91b4d7a4bad4f8c1ea1c2a19477)
- [Authorized holder’s review request recorded, block 1,903,488](https://rpc.latest.testnets.gno.land/tx?hash=0xdff670d13a6b242c6d68851d8501860498aa2e4c4d283364654aa434a39950da)

The veto preserved two existing bookings; the later path added a third booking without consuming the unused vacancy. This is evidence for the booking workflow only. The final two receipts describe the earlier v1 review request; they do not validate intake v2. The earlier 24-call rehearsal did not attempt a duplicate.

## Inspection pointers

- Core `Render` offers the official roster for a clinic. `BoothDecision(clinicID)` identifies the chosen route; `BoothPathState(clinicID, vacancyID)` exposes a particular route state. For a waitlist plan, look up `WaitlistState(clinicID, planID)`. The view definitions are in [core source](../booth-rescue/packages/slotswitch).
- Intake `ClaimedBy(clinicID, slotID)` concerns only the active, confirmed booking revision. For a known historical revision, call `ClaimedByRevision(clinicID, slotID, revision)`. In the v2 lifecycle fixture, inspect slot 1 revisions 1 and 2 separately; an inactive slot has no current claim. The method does not enumerate all history. `Claim` has no wall clock cutoff; the origin must hold the active, confirmed current revision and can file once for that revision. Cancellation clears current eligibility and keeps historical records. See [intake source](../booth-rescue/packages/intake/intake.gno).
