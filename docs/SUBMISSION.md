# SlotSwitch submission

## Project name

SlotSwitch

## Short description

Recover mentor appointments when several teams need new times. SlotSwitch finds compatible exchanges, asks every affected team to approve its exact move, and updates the shared roster in one transaction per exchange.

## Full description

### The problem

A mentor clinic can be fully booked and still have teams who cannot attend their assigned times. A direct swap may help nobody, while a rotation involving several teams can give each of them a suitable appointment. Coordinating that change across two desks introduces another question: which roster should everyone follow after the teams agree?

### What SlotSwitch does

SlotSwitch gives two mentor desks a shared appointment registry. Each desk issues its own appointments. Teams keep their current bookings while an exchange is proposed and reviewed. Every affected team approves the exact appointment it gives and receives. The final team can approve and settle together, updating all bookings in that exchange in one Onyx transaction.

The recovery workspace collects availability in the organizer's browser and finds disjoint exchanges of two to four teams across up to 12 eligible bookings. It maximizes the requests matched within those bounds, then minimizes moves by flexible teams. Each suggested exchange is reviewed and settled separately.

Desks can import a roster, share availability requests, hand planning information to the other desk and track confirmed proposals. The shared recovery status reads the selected proposals and both desk rosters at the same committed block. V4 also supports approved transfers between clinics, including a move into an open appointment.

### A public result you can inspect

Clinic #10 contains 12 synthetic appointments on Onyx testnet. In the recorded availability, four teams needed another time and pairwise swaps matched none of their requests. A four team rotation matched all four.

The recorded transaction history shows the proposing team opening the exchange, two further approvals, and the final approval settling all four moves. The other eight appointments stayed unchanged. The application links the before and after assignments, approval transactions, settlement receipt and both desk rosters.

This is a public technical rehearsal with synthetic bookings. It is not evidence of independent customer adoption or four real teams attending a clinic.

### Why Gno

Gno is the authority for bookings, issuer permissions, exact proposals, approvals, cutoff checks and settlement. The browser proposes a plan; the realm checks the current state before it changes assignments. A change to an affected booking makes the old exchange stale. Participants can withdraw approval before settlement, and appointments that have already started cannot be moved by the recovery flow.

Both desks can inspect the same committed result through the hosted application or the realm's own view. The participant who approves an exchange does not need to trust a browser preview as proof that the roster changed.

### What makes the approach useful

Multiway matching already exists in scheduling products. A coordinator with permission to edit both calendars can also apply a compatible assignment. SlotSwitch's focus is the combination of separate issuer control, each participant's exact authorization, and one settlement for the whole approved exchange in a roster both desks agree to honor.

The application makes the coordination visible: who gives and receives each appointment, whose approval is still needed, what actually settled, and which roster the desks should now use.

### Scope and limits

SlotSwitch is a testnet application. It controls the appointments in its own registry and does not synchronize Google Calendar or other external booking systems. Desk operators must agree to honor its roster. It cannot prove attendance or make a mentor deliver a session.

Wallet addresses, aliases and bookings are public. Meeting links should be shared separately. Availability replies and handoff files are unsigned planning inputs, and anyone with a copy can read the selected times. Final authority comes from each participant's signed approval of the exact exchange.

The planner is bounded to two to four participant cycles across 12 eligible bookings. Its result is not a claim of a globally optimal schedule across arbitrary calendars. Wallet setup, testnet gas and storage deposits remain part of using the application. The evidence published here demonstrates software behavior; independent operational adoption remains unverified.

## Submission links

| Field | Link |
| --- | --- |
| Live application | https://slotswitch.dolepee.com |
| Interactive Clinic #10 replay, no wallet needed | https://slotswitch.dolepee.com/example?scenario=clinic-10 |
| Confirmed receipt and approval history | https://slotswitch.dolepee.com/v4/clinic/10/proposal/1 |
| Desk A roster | https://slotswitch.dolepee.com/v4/clinic/10?desk=a |
| Desk B roster | https://slotswitch.dolepee.com/v4/clinic/10?desk=b |
| Public source | https://github.com/dolepee/slotswitch |
| Current V4 realm | https://onyx.testnets.gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/slotswitch/v4 |
| Settlement transaction | https://rpc.onyx.testnets.gno.land/tx?hash=0x7339DC0A435B2C81186E97D26EDA9AED41BDE37972B9C9A4B0F0C587F732DCBB |

## Before pasting into DoraHacks

Record and upload the demonstration described in [DEMO.md](DEMO.md), then supply its real URL in the required video field. No video URL is assumed in this draft. Confirm that the public repository and hosted application contain the intended release. Do not add test counts, user counts or adoption claims that are not supported by the final evidence.

## Sources for the description

Current behavior and setup: [README](../README.md). Recorded Clinic #10 inputs and transaction references: [hosted recovery proof](../public/hosted-recovery-proof.json). Existing multiway scheduling example: [Capillary's published explanation](https://capillaryhealth.com/resources/three-way-shift-swap).
