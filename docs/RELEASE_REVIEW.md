# Release review, 29 November 2026

## Decision

Keep SlotSwitch and complete the current release. The working recovery planner, exact participant approvals, shared roster and public receipts make a more defensible entry than starting another unvalidated product in the remaining build window. This is an execution judgment, not a predicted prize probability.

The first prize remains $2,000 upfront. The $40,000 event headline includes conditional later retention awards. The submission deadline is 18 December 2026 at 02:00 WAT. The official criteria allocate 40% to technical quality and 20% each to user appeal, creativity, and documentation and demonstration. See the [official event](https://dorahacks.io/hackathon/gnome-tavern/detail).

## Findings resolved in this release

### Availability could disappear between tabs

An older planner tab wrote its complete saved array when one answer changed. If another tab had accepted a reply meanwhile, the older tab could erase it. Clear had the same behavior.

Every availability write now reads, merges and writes under a common browser lock for that clinic. Unrelated answers survive. A changed answer for the same team requires an explicit review, and that review is checked again before replacement. Incoming changes notify the organizer without replacing unsaved form edits. If shared persistence cannot be coordinated, the app keeps a clearly labeled draft in the current tab and provides the existing download path.

This coordinates updated tabs in the same browser origin. It is not cross device storage. Reload open planner tabs when deploying this release so they all use the same write protocol.

### Replacement appointments could lose their new answers

Canceled appointments retained old answers. A new valid answer could become the thirteenth record, then disappear when the next read kept only the first twelve. Loading and saving now prioritize answers matching current booking IDs, revisions and holders before applying the twelve answer bound. The regression covers cancellation, replacement, loading old data and reloading the bounded result.

### The signed local guide exercised the original realm

The original `scripts/local_sdk.py` targets V1. The new V4 harness exercises the version used by the current app with two desk accounts and twelve bookings. The release workflow checks the current realm and its signed lifecycle as well as the frontend.

## Observed verification

| Check | Result | Scope |
| --- | --- | --- |
| Frontend tests | 56 passed | Includes the original lost update, conflict review, serialized writes and replacement booking regression |
| Production build | Passed | TypeScript and Vite build; release workflow explicitly enables V4 |
| Existing V4 interpreter tests | 7 passed | Current V4 functional tests on the pinned Gno runtime |
| Signed local V4 lifecycle | 30 accepted calls | Disposable accounts, two desks, twelve bookings, four approvals, final settlement, eight untouched bookings and matching receipt |
| Archived public recovery evidence | Passed | Earlier nine request example, refusals, V3 receipts and an earlier V4 settlement |
| Current hosted recovery evidence | Passed | Clinic #10 exact four calls, receipt, planner result and current roster against recorded baseline |
| Live browser walkthrough | Passed on the existing hosted release | Homepage, four to zero replay edit, confirmed receipt, approval history and shared status |
| Narrow viewport | 390 pixels without horizontal overflow | Existing hosted replay; this does not establish mobile wallet signing |

The local UI preview was not reachable from the connected browser. The new availability panel was checked through its focused regression logic and production compilation; an interactive two tab check of that new panel was not completed in this environment. CI results for the exact published revision should be read in GitHub Actions.

The live and local clinics are synthetic rehearsals. Separate signing accounts are not evidence of independent customers. Recorded availability is an input to the planner, not a fact authenticated by the chain. The hosted verifier explicitly distinguishes current revision one bookings and the recorded baseline from a historical VM snapshot.

## Competitive position

Existing scheduling products already support multiway swaps, including exchanges larger than three. [Capillary](https://capillaryhealth.com/resources/three-way-shift-swap) is a direct precedent. The original contribution to emphasize is the shared appointment registry, separately authorized issuers, each participant's exact consent and settlement of the whole exchange.

Current entrants such as [Admit One](https://github.com/sontrh/admit-one) publish a clear consumer story, live realm and demonstration. Working deployment and test counts are baseline evidence. SlotSwitch should lead with the useful result: recovering appointments that direct swaps cannot resolve while keeping the desks on one confirmed roster.

Independent usability and actual issuer acceptance remain unverified. They would strengthen user appeal, but the rules do not make a pilot population an eligibility requirement. Lack of a pilot alone does not justify discarding a working product for another unvalidated idea.

## Finish the entry

Use [SUBMISSION.md](SUBMISSION.md) for the description and links. [DEMO.md](DEMO.md) supplies one recording path, a 188 word voiceover and ready to adjust SRT captions. It uses the existing public rehearsal and does not require staging another wallet transaction. [USER_TRIAL.md](USER_TRIAL.md) provides a small optional independent walkthrough and separates usability from real adoption.

The remaining publication tasks are to deploy the reviewed frontend, record and upload the demonstration, and submit its actual URL with the public repository and live realm. No video upload, outreach or DoraHacks submission is claimed by these files.
