package slotswitch

import "testing"

func TestRecoveryConflictsOnlyIncludeFutureBookedEdges(t *testing.T) {
	const first = address("g1nqku45rmvn80670d4we4z92degjwjp6nhm7ucq")
	const second = address("g1pv9rp868aqa9dkmxag2aweas2q00nvncz6548a")
	const now = int64(900)
	c := &clinic{id: 810}
	starting := bookingRef{clinicID: c.id, slotID: 2, start: 1800, revision: 3}
	addSchedule(holderSchedule, first, starting)
	defer removeSchedule(holderSchedule, first, starting)

	roster := []ReservationView{
		{ID: 1, Holder: second, Start: now, Revision: 1, Active: true},
		{ID: 2, Holder: first, Start: 1800, Revision: 3, Active: true},
		{ID: 3, Holder: second, Start: 3600, Revision: 7, Active: true},
		{ID: 4, Start: 3800, Revision: 1, Active: true},
	}
	other := &clinic{id: 811, activeByHolder: make(map[address]int), bookingGeneration: make(map[address]int)}
	provisional := slot{holder: first, start: 2699 + appointmentSeconds, revision: 1, active: true}
	addHolderBooking(other, 3, provisional)
	if conflicts := recoveryConflicts(c, roster, now); len(conflicts) != 0 {
		t.Fatalf("an unconfirmed appointment should not block recovery: %v", conflicts)
	}
	addConfirmedHolderBooking(other, 3, provisional)
	defer removeHolderBooking(other, 3, provisional)
	conflicts := recoveryConflicts(c, roster, now)
	want := RecoveryConflictView{2, 3, 3, 7}
	if len(conflicts) != 1 || conflicts[0] != want {
		t.Fatalf("got %v, want only %v", conflicts, want)
	}
}

func TestFourHolderRotationPreservesEachAppointmentIdentity(t *testing.T) {
	holders := [4]address{"a", "b", "c", "d"}
	p := &plan{size: 4}
	for index, holder := range holders {
		p.old[index] = slot{issuer: address("desk"), holder: holder, start: int64(index) * appointmentSeconds,
			revision: index + 1, active: true}
	}
	for index, old := range p.old {
		want := old
		want.holder = holders[(index+3)%4]
		want.revision++
		if got := rotatedSlot(p, index); got != want {
			t.Fatalf("appointment %d: got %v, want %v", index, got, want)
		}
	}
}

func TestEquivalentOpenCycleMatchesExactDirectionAcrossOpeners(t *testing.T) {
	makePlan := func(ids [maxCycleSize]int, expiry int64) *plan {
		p := &plan{slots: ids, expiry: expiry}
		for i, id := range ids {
			if id == 0 {
				break
			}
			p.size++
			p.old[i] = slot{start: int64(id) * appointmentSeconds, revision: 1, active: true}
		}
		return p
	}
	original := makePlan([maxCycleSize]int{1, 2, 3}, 90)
	rotated := makePlan([maxCycleSize]int{2, 3, 1}, 99)
	reversed := makePlan([maxCycleSize]int{2, 1, 3}, 99)
	differentSize := makePlan([maxCycleSize]int{2, 3, 1, 4}, 99)
	changed := *rotated
	changed.old[1].revision++
	c := &clinic{
		plans: map[int]*plan{1: original}, openByProposer: map[address]int{address("holder"): 1},
	}
	for _, candidate := range []*plan{original, rotated} {
		if !hasEquivalentOpenCycle(c, candidate, 89) {
			t.Fatal("the same directed moves must share one open proposal")
		}
	}
	for _, candidate := range []*plan{reversed, differentSize, &changed} {
		if hasEquivalentOpenCycle(c, candidate, 89) {
			t.Fatal("distinct moves or reviewed revisions must remain eligible")
		}
	}
	if hasEquivalentOpenCycle(c, rotated, 90) {
		t.Fatal("the next proposal can open at the original proposal's expiry")
	}
	original.settled = true
	if hasEquivalentOpenCycle(c, rotated, 89) {
		t.Fatal("settled proposals must never reserve a directed cycle")
	}
}
