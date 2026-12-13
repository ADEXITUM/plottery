package motion

import (
	"testing"

	"plottery.local/agent/internal/grbl"
)

func TestStatusMustLieOnAnAlreadySentSegment(t *testing.T) {
	start := grbl.Position{1, 1, 0}
	sent := []Block{{Target: grbl.Position{1, 1, 4.5}}, {Target: grbl.Position{8, 8, 4.5}}, {Target: grbl.Position{8, 8, 0}}}
	for _, sample := range []struct {
		pos         grbl.Position
		sent, first int
		valid       bool
	}{
		{grbl.Position{4, 4.03, 4.49}, 2, 0, true},
		{grbl.Position{4, 6, 4.5}, 2, 0, false}, // inside rectangle but off the writing line
		{grbl.Position{4, 4, 3}, 3, 0, false},   // Z changed while writing
		{grbl.Position{8, 8, 2}, 2, 0, false},   // lift has not been sent yet
		{grbl.Position{8, 8, 2}, 3, 0, true},
		{grbl.Position{1, 1, 2}, 3, 2, false}, // earlier touchdown already passed
	} {
		st := grbl.Status{State: "Run", Frame: "WPos", Pos: sample.pos}
		_, err := CheckStatus(st, start, sent[:sample.sent], sample.first)
		if (err == nil) != sample.valid {
			t.Fatal(sample, err)
		}
	}
}
