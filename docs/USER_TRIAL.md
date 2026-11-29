# A short SlotSwitch user trial

## Purpose

Use a twenty minute session to discover whether someone understands the exchange and can identify the authoritative result. This is optional evidence to strengthen the entry. It is not a hackathon eligibility requirement.

Choose the appropriate level of evidence. A usability walkthrough and a real operational pilot answer different questions.

## Option 1: unfamiliar person, no wallet required

Invite someone who has not helped build SlotSwitch. Show only the public app at first. Do not explain the interface before they try it. This session can be completed by one reviewer and one observer without changing any chain state.

| Minutes | Task | Record |
| --- | --- | --- |
| 0 to 3 | Ask the reviewer to explain what SlotSwitch does after looking at the home page. | Their own words and any unclear terms. |
| 3 to 7 | Ask them to open the Clinic #10 example and explain why the four requests cannot be resolved by pairwise swaps. | Whether they locate both scores and understand the rotation. |
| 7 to 10 | Ask them to make Team 1 unavailable for Team 2's appointment, then restore the original example. | Whether they find the control, understand the changed result and know that the edit stays local. |
| 10 to 15 | Ask them to find proof of what actually settled and identify the approval that changed the bookings. | The path they take, any hints needed, and whether they distinguish recorded transactions from a new action. |
| 15 to 18 | Ask them to find both desk rosters and explain which one an operator should honor. | Whether the common block reference and settled state are understood. |
| 18 to 20 | Ask what would stop them using this at a clinic and which step felt hardest. | Their exact concern, not a suggested answer. |

Write down observed time only if you actually measured it. Mark each task as completed unaided, completed after a hint, or not completed. Record errors and hesitations. Do not turn one person's result into a general percentage or a claim of market demand.

## Option 2: two desk operators and participants

This checks whether the product can support a jointly run clinic. Use two operators who would actually issue appointments and two to four participants who would use them. For a four participant rotation, use four participants. Prepare wallets, testnet funds and the initial roster before the twenty minute observation window, and record setup effort separately.

Operators should answer this question before signing anything:

"If an approved exchange settles in SlotSwitch, will you use that resulting roster to decide which team receives each appointment?"

Record yes, no, or a condition in their own words. If an external calendar remains authoritative and SlotSwitch is only a demonstration, record that limitation.

During the session, ask the operators to collect availability and review one compatible exchange. Have each participant independently explain the appointment they give and receive before approving. Let the final participant approve and settle. Ask each operator to read the new assignments from their own device or browser, and ask each participant to find their confirmed booking.

If the participants do not have genuine scheduling conflicts, label this as an independent usability rehearsal with synthetic appointments. Do not manufacture a scheduling problem and report it as customer demand.

If the clinic and appointments are real, operational adoption requires the desks to honor the result when those sessions take place. Capture that later confirmation separately. Finishing a signing exercise does not establish that mentorship was delivered.

## Record the result

Copy this template for each session. Leave unknown answers blank.

| Field | Observed result |
| --- | --- |
| Date and duration | |
| Evidence level: usability walkthrough, signing rehearsal, or real clinic | |
| Reviewer roles and number of independent people | |
| Was the builder also operating any participant account? | |
| Wallet and faucet setup time, measured separately | |
| Tasks completed without help | |
| Tasks needing hints or intervention | |
| Errors or rejected transactions encountered | |
| Were preferences, local replay edits and final approvals understood? | |
| Did both operators agree to honor the registry? | |
| Did both operators identify the same final assignments? | |
| Would they use it again, and under what condition? | |
| Any later confirmation that real appointments were honored | |
| Changes made after observing the trial | |

Ask permission before quoting feedback or sharing a recording. Use short aliases in any public evidence. Do not request private keys or seed phrases. Have participants control their own signing actions.

## Honest reporting examples

"One unfamiliar reviewer completed four of five interface tasks without a hint. They initially confused the replay with a new transaction, so we changed the explanation."

Use that sentence only if those are the actual observations.

"Two independent desk operators and four participants completed a testnet rehearsal with synthetic appointments. Both desks found the same result. A real clinic pilot has not yet taken place."

Use that sentence only if each stated participant and action can be supported. If no trial occurs, state that independent usability and adoption remain unverified.
