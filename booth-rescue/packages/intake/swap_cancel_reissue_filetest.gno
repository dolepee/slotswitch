// PKGPATH: gno.land/r/slotcheck
package slotcheck

import (
	"testing"
	"time"
	intake "gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/booth_rescue/intake/v2"
	slots "gno.land/r/g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u/booth_rescue/slotswitch/v1"
)

func main(cur realm) {
	deskA := address("g1pv9rp868aqa9dkmxag2aweas2q00nvncz6548a")
	deskB := address("g10xpmq29xsk7qf8kmzamarcalxu6vkzdgetqm6l")
	teamA := address("g1nqku45rmvn80670d4we4z92degjwjp6nhm7ucq")
	teamB := address("g1xwxxnvsqfcv88wk0y43q5s7n5lcp3hzll797xy")
	eq := func(got, want string) {
		if got != want { panic("unexpected claim: "+got+" wanted "+want) }
	}
	now := time.Now().Unix()
	start := (now/900+8)*900
	testing.SetRealm(testing.NewUserRealm(deskA))
	clinic := slots.Create(cross(cur), deskB, start, start+5400, start-60)
	slots.Enroll(cross(cur), clinic, teamA, "Fictional A")
	slots.Enroll(cross(cur), clinic, teamB, "Fictional B")
	testing.SetRealm(testing.NewUserRealm(deskB))
	slots.Accept(cross(cur), clinic, 3)
	first := slots.Issue(cross(cur), clinic, start, teamA)
	second := slots.Issue(cross(cur), clinic, start+900, teamB)
	_ = second
	testing.SetRealm(testing.NewUserRealm(teamA))
	eq(intake.ClaimedBy(867, first), "")
	slots.ConfirmBooking(cross(cur), clinic, first, 1)
	testing.SetRealm(testing.NewUserRealm(teamB))
	slots.ConfirmBooking(cross(cur), clinic, second, 1)
	testing.SetRealm(testing.NewUserRealm(teamA))
	intake.Claim(cross(cur), clinic, first)
	eq(intake.ClaimedBy(clinic, first), teamA.String())
	plan := slots.ProposeCycle(cross(cur), clinic, first, second, 0, 0, 1, 1, 0, 0, start-120)
	testing.SetRealm(testing.NewUserRealm(teamB))
	slots.ApproveAndSettle(cross(cur), clinic, plan)
	eq(intake.ClaimedBy(clinic, first), "")
	eq(intake.ClaimedByRevision(clinic, first, 1), teamA.String())
	testing.SetRealm(testing.NewUserRealm(teamA))
	testing.SetRealm(testing.NewUserRealm(teamB))
	intake.Claim(cross(cur), clinic, first)
	eq(intake.ClaimedBy(clinic, first), teamB.String())
	eq(intake.ClaimedByRevision(clinic, first, 2), teamB.String())
	testing.SetRealm(testing.NewUserRealm(deskB))
	slots.CancelSlot(cross(cur), clinic, first, 2)
	eq(intake.ClaimedBy(clinic, first), "")
	eq(intake.ClaimedByRevision(clinic, first, 1), teamA.String())
	eq(intake.ClaimedByRevision(clinic, first, 2), teamB.String())
	testing.SetRealm(testing.NewUserRealm(teamB))
	// The same desk should be able to issue the exact same time to the
	// cancelled holder again. This exercises both calendar indexes.
	testing.SetRealm(testing.NewUserRealm(deskB))
	reissued := slots.Issue(cross(cur), clinic, start, teamB)
	if reissued != 3 { panic("expected a fresh slot, not overwrite") }
	if slots.BookingConfirmed(clinic, first, 2) || slots.BookingConfirmed(clinic, reissued, 1) { panic("canceled or unconfirmed slot indexed") }
	eq(intake.ClaimedBy(clinic, reissued), "")
	testing.SetRealm(testing.NewUserRealm(teamB))
	slots.ConfirmBooking(cross(cur), clinic, reissued, 1)
	if !slots.BookingConfirmed(clinic, reissued, 1) { panic("new appointment not indexed") }
	intake.Claim(cross(cur), clinic, reissued)
	eq(intake.ClaimedBy(clinic, reissued), teamB.String())
	eq(intake.ClaimedBy(clinic, first), "")
	eq(intake.ClaimedByRevision(clinic, first, 1), teamA.String())
	eq(intake.ClaimedByRevision(clinic, first, 2), teamB.String())
	if !slots.BookingConfirmed(clinic, second, 2) { panic("untouched swapped appointment changed") }
	println("swap, cancel, same-time reissue, confirm and review request: PASS")
}

// Output:
// swap, cancel, same-time reissue, confirm and review request: PASS
