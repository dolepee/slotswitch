package slotswitch

import "testing"

func TestScheduleChecksAdjacentBucketsAndOnlyReleasesExactBooking(t *testing.T) {
	const account = address("g1nqku45rmvn80670d4we4z92degjwjp6nhm7ucq")
	index := make(schedule)
	first := bookingRef{clinicID: 1, slotID: 1, start: 1799}
	second := bookingRef{clinicID: 2, slotID: 1, start: 2699}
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
		{1800, first, true},
		{1799, second, true},
		{3598, bookingRef{}, true},
		{3599, bookingRef{}, false},
	} {
		if got := scheduleConflict(index, account, boundary.start, boundary.released); got != boundary.blocked {
			t.Fatalf("start %d, released %v: got %v, want %v", boundary.start, boundary.released, got, boundary.blocked)
		}
	}
	removeSchedule(index, account, first.start)
	removeSchedule(index, account, second.start)
	if len(index) != 0 {
		t.Fatal("empty wallet calendar was retained")
	}
}
