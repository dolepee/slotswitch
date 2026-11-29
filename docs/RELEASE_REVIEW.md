# V4 release verification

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

The organizer regression was also exercised in two Chrome tabs on the release build with the recorded Clinic #10 inputs. It covered concurrent answers, competing edits to the same team, a third change during conflict review, and exporting a tab-only draft when shared locks or storage were unavailable. Separate Chrome profiles verified the proposal invite and the confirmed approval link with test wallet responses that made no Onyx transactions.

The current release can be checked with `npm test`, `VITE_SLOTSWITCH_V4=true npm run build`, and `npm run verify:onyx`. See [GitHub Actions](https://github.com/dolepee/slotswitch/actions) for checks on a specific commit and the [README](../README.md) for local Gno setup.

The live and local clinics are synthetic rehearsals. Recorded availability is an input to the planner. The public verifier checks the original two signed issuing batches, all four approvals, the settlement receipt, and the current roster. Both issuing batches precede the proposal. The [Clinic #10 replay](https://slotswitch.dolepee.com/example?scenario=clinic-10) shows the full before-and-after comparison.
