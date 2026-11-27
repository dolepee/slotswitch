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
