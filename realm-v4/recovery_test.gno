package slotswitch

import "testing"

func TestRecoveryConflictsOnlyIncludeFutureBookedEdges(t *testing.T) {
	const first = address("g1nqku45rmvn80670d4we4z92degjwjp6nhm7ucq")
	const second = address("g1pv9rp868aqa9dkmxag2aweas2q00nvncz6548a")
	const now = int64(900)
	c := &clinic{id: 810}
	addSchedule(holderSchedule, first, bookingRef{c.id, 2, 1800})
	defer removeSchedule(holderSchedule, first, 1800)
	addSchedule(holderSchedule, first, bookingRef{811, 3, 2699 + appointmentSeconds})
	defer removeSchedule(holderSchedule, first, 2699+appointmentSeconds)

	roster := []ReservationView{
		{ID: 1, Holder: second, Start: now, Revision: 1, Active: true},
		{ID: 2, Holder: first, Start: 1800, Revision: 3, Active: true},
		{ID: 3, Holder: second, Start: 3600, Revision: 7, Active: true},
		{ID: 4, Start: 3800, Revision: 1, Active: true},
	}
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
