# SlotSwitch v3 realm

This Gno realm coordinates 15-minute appointments between teams and independently authorized desks. It uses a distinct versioned package path. Each realm version has its own clinic IDs, appointments and receipts. Create new clinics here to use the v3 rules.

## Appointments

- A clinic starts as a draft. The invited desk confirms its exact draft revision before either desk can issue appointments. After acceptance, one desk can propose a wallet and public alias with `ProposeMember`. The other desk accepts those exact terms with `ApproveMember`.
- Each team can hold one active appointment per clinic. Team bookings and issuing desk bookings cannot overlap within their respective calendars across v3 clinics. An issuing desk's vacant appointment reserves the same calendar time. Adjacent 15-minute appointments can share a boundary.
- `OfferSlot` publishes an active vacancy. `AssignSlot` lets the issuing desk fill an active vacancy for an enrolled team, with the reviewed slot revision and the same calendar and holder checks as `Issue`.
- `CancelSlot` requires the issuing desk, the reviewed revision and a future start. Canceled slots free issuance capacity. IDs are never reused. `Roster` lists active appointments including vacancies, and `RosterPage` reads retained history up to 32 rows at a time.

## Exchanges

An in-clinic swap or rotation requires approval from every holder and rechecks times in each holder's calendar at settlement. A cross-clinic transfer requires two distinct issuing desks. Swapping booked appointments requires both holders and both issuers. Moving into an explicit vacancy requires the moving holder and both issuers. The former appointment becomes an active vacancy. Only a participant may settle either kind of exchange. Settlement updates appointments and holder calendars together and records the pre- and post-settlement assignments in the receipt.

For a cross-clinic transfer, each incoming holder must be enrolled in the destination and have no active appointment there. A proposal captures the reviewed appointment revisions and the incoming holder's destination booking generation. An intervening destination booking invalidates earlier consent permanently, even if it is canceled later. An overlapping commitment in a different clinic can temporarily block settlement. While an unexpired transfer is blocked or stale, its participants can revoke their own approval, its proposer can withdraw, and either affected issuing desk can cancel it. A proposer can have up to four open or blocked cross-clinic transfers. Later proposals can prune the same proposer's terminal drafts. Successful receipts remain addressable by their original IDs.

Roles `0` and `1` are the source and destination holders. Roles `2` and `3` are the corresponding issuing desks. A vacancy has empty holder and alias fields, so a move into one exposes only roles `0`, `2` and `3`.

Use public team aliases. Calendar checks use the participating wallets and the appointments held in this realm.
