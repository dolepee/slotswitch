# SlotSwitch v5 realm

This Gno realm coordinates 15-minute appointments between teams and independently authorized desks. Each realm version has its own clinic IDs, appointments and receipts.

## Appointments

- A clinic starts as a draft. The invited desk confirms its exact draft revision before either desk can issue appointments. The agreed exchange cutoff can fall during the clinic. After acceptance, one desk can propose a wallet and public alias with `ProposeMember`. The other desk accepts those exact terms with `ApproveMember`.
- Each team can hold one active appointment per clinic. An issuing desk's booked or vacant appointment reserves that desk's calendar time across v5 clinics. A wallet's holder calendar includes appointments confirmed by that holder or authorized through a settled exchange. Adjacent 15-minute appointments can share a boundary.
- `OfferSlot` publishes an active vacancy. `AssignSlot` lets the issuing desk fill an active vacancy for an enrolled team, with the reviewed slot revision and the same calendar and holder checks as `Issue`.
- `Issue` and `AssignSlot` enter the assignment on the clinic roster. The holder can call `ConfirmBooking(clinicID, slotID, expectedRevision)` to add their exact upcoming appointment to their holder calendar. The contract rejects a conflicting confirmation and checks that the same holder and revision remain assigned. `BookingConfirmed(clinicID, slotID, expectedRevision)` reads the indexed confirmation for the current assignment. Confirmation leaves the roster assignment and its revision intact.
- `CancelSlot` requires the issuing desk, the reviewed revision and a future start. Canceled slots free issuance capacity. IDs are never reused. `Roster` lists active appointments including vacancies, and `RosterPage` reads retained history up to 32 rows at a time.

## Exchanges

An in-clinic exchange has two, three, or four holders. Each holder moves to the next appointment in the proposal, with the last holder taking the first slot. `ProposeCycle` records the exact slot revisions and the initiating holder’s approval. Its expiry must be before every affected appointment and at or before the agreed clinic cutoff. A directed cycle of the same slot revisions can have one open proposal, regardless of which holder opens it. All other holders must approve. The final unapproved holder can sign `ApproveAndSettle` to give consent and settle in one transaction. Separate approval, revocation and settlement remain available.

`RecoverySchedule` reads the clinic, roster, block time and blocked assignment edges together. Each edge contains the source and destination slot IDs and revisions. Proposals and settlements independently recheck holder calendars. An unconfirmed roster assignment in another clinic has no effect on the holder's recovery options.

A cross-clinic transfer requires two distinct issuing desks. Swapping booked appointments requires both holders and both issuers. Moving into an explicit vacancy requires the moving holder and both issuers. The former appointment becomes an active vacancy. Only a participant may settle either kind of exchange. Settlement indexes the replacement bookings authorized by each holder's approval and records the pre- and post-settlement assignments in the receipt. Releasing an appointment checks the exact indexed clinic, slot, and revision for the holder.

For a cross-clinic transfer, each incoming holder must be enrolled in the destination and have no active appointment there. A proposal captures the reviewed appointment revisions and the incoming holder's destination booking generation. An intervening destination booking invalidates earlier consent permanently, even if it is canceled later. An overlapping commitment in a different clinic can temporarily block settlement. While an unexpired transfer is blocked or stale, its participants can revoke their own approval, its proposer can withdraw, and either affected issuing desk can cancel it. A proposer can have up to four open or blocked cross-clinic transfers. Later proposals can prune the same proposer's terminal drafts. Successful receipts remain addressable by their original IDs.

Roles `0` and `1` are the source and destination holders. Roles `2` and `3` are the corresponding issuing desks. A vacancy has empty holder and alias fields, so a move into one exposes only roles `0`, `2` and `3`.

Use public team aliases. Calendar checks use the participating wallets and the appointments held in this realm.
