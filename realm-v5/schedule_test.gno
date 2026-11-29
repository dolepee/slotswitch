package slotswitch

import "testing"

func TestScheduleChecksAdjacentBucketsAndOnlyReleasesExactBooking(t *testing.T) {
	const account = address("g1nqku45rmvn80670d4we4z92degjwjp6nhm7ucq")
	index := make(schedule)
	first := bookingRef{clinicID: 1, slotID: 1, start: 1799, revision: 2}
	second := bookingRef{clinicID: 2, slotID: 1, start: 2699, revision: 7}
	addSchedule(index, account, first)
	addSchedule(index, account, second)
	for _, boundary := range []struct {
		start    int64
		released bookingRef
		blocked  bool
	}{
		{899, bookingRef{}, false},
		{900, bookingRef{}, true},
		{1799, first, false},
		{1799, bookingRef{clinicID: 1, slotID: 1, start: 1799, revision: 1}, true},
		{1800, first, true},
		{1799, second, true},
		{3598, bookingRef{}, true},
		{3599, bookingRef{}, false},
	} {
		if got := scheduleConflict(index, account, boundary.start, boundary.released); got != boundary.blocked {
			t.Fatalf("start %d, released %v: got %v, want %v", boundary.start, boundary.released, got, boundary.blocked)
		}
	}
	removeSchedule(index, account, first)
	removeSchedule(index, account, second)
	if len(index) != 0 {
		t.Fatal("empty wallet calendar was retained")
	}
}

func TestProvisionalRosterUpdatesCannotBlockOrEraseAConfirmedBooking(t *testing.T) {
	const account = address("g1nqku45rmvn80670d4we4z92degjwjp6nhm7ucq")
	oldCalendars := holderSchedule
	defer func() { holderSchedule = oldCalendars }()
	holderSchedule = make(schedule)
	first := &clinic{id: 11, activeByHolder: make(map[address]int), bookingGeneration: make(map[address]int)}
	second := &clinic{id: 22, activeByHolder: make(map[address]int), bookingGeneration: make(map[address]int)}
	appointment := slot{holder: account, start: 1801, revision: 1, active: true}
	addHolderBooking(first, 1, appointment)
	addHolderBooking(second, 1, appointment)
	if scheduleConflict(holderSchedule, account, 1801, bookingRef{}) || first.activeByHolder[account] != 1 || first.bookingGeneration[account] != 1 {
		t.Fatal("provisional assignment must affect the clinic only")
	}
	addConfirmedHolderBooking(first, 1, appointment)
	removeHolderBooking(second, 1, appointment)
	if !scheduleConflict(holderSchedule, account, 1801, bookingRef{}) || second.activeByHolder[account] != 0 || second.bookingGeneration[account] != 2 {
		t.Fatal("removing an unconfirmed appointment must leave a different confirmed reference intact")
	}
	removeHolderBooking(first, 1, appointment)
	if scheduleConflict(holderSchedule, account, 1801, bookingRef{}) {
		t.Fatal("removing the exact confirmed appointment should release its time")
	}
}
