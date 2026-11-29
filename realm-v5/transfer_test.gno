package slotswitch

import "testing"

func TestTransferExpiryAndTerminalState(t *testing.T) {
	expiry := int64(1800000000)
	p := &transfer{expiry: expiry}
	if state := transferState(p, expiry-1); state != "stale" {
		t.Fatalf("unavailable clinics before expiration: %s", state)
	}
	if state := transferState(p, expiry); state != "expired" {
		t.Fatalf("expiration at cutoff: %s", state)
	}
	for _, terminal := range []string{"settled", "withdrawn", "canceled"} {
		p.terminal = terminal
		if state := transferState(p, expiry+1); state != terminal {
			t.Fatalf("terminal state after expiration: got %s, want %s", state, terminal)
		}
	}
	if state := transferState(nil, expiry); state != "closed" {
		t.Fatalf("unknown proposal: %s", state)
	}
}

func TestTransferKeepsIssuerAndStart(t *testing.T) {
	const firstHolder = address("g1nqku45rmvn80670d4we4z92degjwjp6nhm7ucq")
	const secondHolder = address("g1pv9rp868aqa9dkmxag2aweas2q00nvncz6548a")
	const firstIssuer = address("g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u")
	const secondIssuer = address("g10xpmq29xsk7qf8kmzamarcalxu6vkzdgetqm6l")
	p := &transfer{before: [2]slot{
		{issuer: firstIssuer, holder: firstHolder, start: 10, revision: 1, active: true},
		{issuer: secondIssuer, holder: secondHolder, start: 20, revision: 2, active: true},
	}}
	if got := transferredSlot(p, 0); got != (slot{issuer: firstIssuer, holder: secondHolder, start: 10, revision: 2, active: true}) {
		t.Fatalf("incorrect source slot after transfer: %v", got)
	}
	if got := transferredSlot(p, 1); got != (slot{issuer: secondIssuer, holder: firstHolder, start: 20, revision: 3, active: true}) {
		t.Fatalf("incorrect destination slot after transfer: %v", got)
	}
}

func TestDestinationGenerationCannotReturnToItsApprovedValue(t *testing.T) {
	const originHolder = address("g1nqku45rmvn80670d4we4z92degjwjp6nhm7ucq")
	const originIssuer = address("g1emaatyzwwlgzhpxvpsnmx385h2v5pklkqdju3u")
	const destinationIssuer = address("g10xpmq29xsk7qf8kmzamarcalxu6vkzdgetqm6l")
	oldClinics, oldHolderSchedule := clinics, holderSchedule
	defer func() { clinics, holderSchedule = oldClinics, oldHolderSchedule }()
	holderSchedule = make(schedule)
	first := slot{holder: originHolder, issuer: originIssuer, start: 3600, revision: 1, active: true}
	second := slot{issuer: destinationIssuer, start: 4500, revision: 1, active: true}
	from := &clinic{id: 1, accepted: true, slots: map[int]slot{1: first}}
	to := &clinic{id: 2, accepted: true, slots: map[int]slot{1: second},
		members: map[address]string{originHolder: "Team"}, activeByHolder: make(map[address]int),
		bookingGeneration: make(map[address]int)}
	clinics = map[int]*clinic{1: from, 2: to}
	p := &transfer{clinics: [2]int{1, 2}, slots: [2]int{1, 1}, before: [2]slot{first, second}, expiry: 900}
	if state := transferState(p, 100); state != "open" {
		t.Fatalf("valid vacancy before intervening booking: %s", state)
	}
	intervening := slot{holder: originHolder, issuer: destinationIssuer, start: 5400, revision: 1, active: true}
	addHolderBooking(to, 2, intervening)
	if state := transferState(p, 100); state != "stale" {
		t.Fatalf("with intervening booking: %s", state)
	}
	removeHolderBooking(to, 2, intervening)
	if state := transferState(p, 100); state != "stale" {
		t.Fatalf("obsolete consent revived after the intervening booking was removed: %s", state)
	}
}
