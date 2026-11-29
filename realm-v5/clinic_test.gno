package slotswitch

import "testing"

func TestPlanExpiresWhenCommittedBlockReachesCutoff(t *testing.T) {
	expiry := int64(1800000000)
	c := &clinic{}
	p := &plan{expiry: expiry}

	if state := planState(c, p, expiry-2); state != "open" {
		t.Fatalf("last committed block before cutoff: got %s", state)
	}
	if state := planState(c, p, expiry); state != "expired" {
		t.Fatalf("committed block at cutoff: got %s", state)
	}
	if state := planState(c, p, expiry+2); state != "expired" {
		t.Fatalf("first committed block after cutoff: got %s", state)
	}
}
