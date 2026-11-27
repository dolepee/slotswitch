# SlotSwitch v2 realm

Package path `gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/slotswitch/v2`. Gno uses the name `slotswitch` for this versioned path.

This release has its own clinics. The original realm continues to serve its existing clinics and receipts. The original clinic, roster and within-clinic exchange methods keep their signatures in v2.

An enrolled holder can propose exchanging two active 15-minute appointments across distinct accepted clinics. Both holders must be enrolled in their destinations, and each destination must have space under its one-active-booking-per-holder rule. The two affected issuing desks approve alongside both holders. Issuers decide whether their fixed-duration appointments are suitable. The realm preserves the issuer and time of each slot and enforces the holder limit per clinic.

`ApproveTransfer(id, role, approved)` uses roles `0` and `1` for the current holders and `2` and `3` for the issuing desks, in source-slot then destination-slot order. Pass `false` to revoke a role’s approval before settlement. The proposer can withdraw, either issuer can cancel the proposal, and either issuer’s cancellation of an affected booking makes the snapshot stale. Any of the four participants can settle after every role has approved. Two overlapping transfers can be approved, but settling either makes the other stale.

`Transfer(id)` returns the proposed moves and the status of all four approvals. `TransferReceipt(id)` returns the confirmed block, time and the two clinic-specific before and after records. Gnoweb can render the transfer under `transfer/ID` and its confirmed receipt under `transfer/ID/receipt`.
