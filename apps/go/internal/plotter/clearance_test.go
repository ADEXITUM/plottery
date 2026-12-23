package plotter

import (
	"strings"
	"testing"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/sheet"
)

func TestContactRequiresFreshHoverForSameGeometry(t *testing.T) {
	d, port := readyForContact(t)
	probe := `{"face":"upper",` + trialCircle[1:]
	if s := settle(t, d, d.ProbePaperContact(probe, 2)); s.Phase != "error" || len(port.moves) > 0 {
		t.Fatal(s)
	}
	for _, bad := range []struct {
		raw string
		gap float64
	}{
		{strings.Replace(probe, "upper", "lower", 1), 2},
		{strings.Replace(probe, "95,", "96,", 1), 2},
		{probe, 1},
	} {
		s := settle(t, d, d.PreparePaperContact(probe))
		if s.Phase != "hover" || s.Down || s.Checked || s.LiftMM != -1 || port.pos[2] != -1 || d.panel.s.contacts["upper"] != 0 || d.panel.s.contacts["lower"] != 3 {
			t.Fatal(s, port.pos)
		}
		before := len(port.moves)
		if s = settle(t, d, d.ProbePaperContact(bad.raw, bad.gap)); s.Phase != "error" || len(port.moves) != before {
			t.Fatal("unverified descent", s)
		}
		if s = settle(t, d, d.ProbePaperContact(probe, 2)); s.Phase != "error" || len(port.moves) != before {
			t.Fatal("stale hover", s)
		}
	}
	for _, m := range port.moves {
		if m[2] != -1 {
			t.Fatal("descended while measuring", m)
		}
	}
	settle(t, d, d.PreparePaperContact(probe))
	before := len(port.moves)
	if s := settle(t, d, d.ProbePaperContact(probe, 1.1)); s.Phase != "contact" || port.moves[before][2] != .1 || port.pos[2] != -1 {
		t.Fatal(s, port.moves)
	}
	gap := 1.1
	if _, err := d.PaperContact("Web Serial", "upper", &gap); err != nil || d.panel.s.contacts["upper"] != .1 {
		t.Fatal(err, d.panel.s.contacts)
	}
}

func readyForContact(t *testing.T) (*Service, *recordingPort) {
	t.Helper()
	port := &recordingPort{simulatedPort: newSimulator()}
	d := NewBrowserService(port, nil)
	t.Cleanup(d.Close)
	settle(t, d, d.ConnectUSB(205, 281))
	settle(t, d, d.Manual(referenceTR))
	d.panel.s.lift, d.liftReady = -1, true
	d.panel.s.contacts["upper"] = 2
	d.panel.s.contacts["lower"] = 3
	return d, port
}

// A nonzero startup WPos is not a measurement of the carriage on the grid.
// The parking offset must also stay constant after repeated previews.
func TestParkUsesBoundOffsetWithNonzeroWorkCoordinates(t *testing.T) {
	port := &recordingPort{simulatedPort: newSimulator()}
	port.pos = grbl.Position{74.704, -79.398, 0}
	d := NewBrowserService(port, nil)
	t.Cleanup(d.Close)
	settle(t, d, d.ConnectUSB(205, 281))
	if s := settle(t, d, d.Manual(referenceTR)); !s.Bound || s.X != 213 || s.Y != 22 || len(port.moves) != 0 {
		t.Fatal(s, port.moves)
	}
	d.panel.s.lift, d.liftReady = -1, true
	for range 3 {
		if s := settle(t, d, d.CheckStart(referenceJob)); !s.Checked || port.pos[2] != -1 {
			t.Fatal(s, port.pos)
		}
		s := settle(t, d, d.Park(sheet.Clip{Edge: "none"}))
		if s.Phase != "park" || s.X != 200 || s.Y != 30 || port.pos != (grbl.Position{61.704, -71.398, -1}) {
			t.Fatal(s, port.pos)
		}
	}
	for _, move := range port.moves {
		if move[2] != -1 {
			t.Fatal("preview or parking lowered the pen", move)
		}
	}
}

func TestContactRefusesChangedPositionSinceHover(t *testing.T) {
	d, port := readyForContact(t)
	settle(t, d, d.PreparePaperContact(trialCircle))
	before := len(port.moves)
	port.pos[2] += .5
	s := settle(t, d, d.ProbePaperContact(trialCircle, 2))
	if s.Phase != "error" || s.Bound || s.LiftReady || len(port.moves) != before {
		t.Fatal("contact after position changed", s, port.moves)
	}
}

func TestAssistedMarkNeedsConfirmationAndCannotSeekStop(t *testing.T) {
	port := &recordingPort{simulatedPort: newSimulator()}
	port.pos = grbl.Position{74.704, -79.398, 2}
	d := NewBrowserService(port, nil)
	t.Cleanup(d.Close)
	settle(t, d, d.ConnectUSB(205, 281))
	if s := settle(t, d, d.ApproachMark(sheet.Clip{Edge: "right", Depth: 2})); s.Phase != "error" || len(port.moves) != 0 {
		t.Fatal(s, port.moves)
	}
	free := sheet.Clip{Edge: "none"}
	arrived := settle(t, d, d.ApproachMark(free))
	if arrived.Bound || arrived.Phase != "align" || len(port.moves) != 1 || port.pos != (grbl.Position{61.704, -68.898, 2}) || port.feeds[0] != "F180" {
		t.Fatal(arrived, port.moves)
	}
	if s := settle(t, d, d.ApproachMark(free)); s.Phase != "error" || len(port.moves) != 1 {
		t.Fatal(s, port.moves)
	}
	if s := settle(t, d, d.CheckStart(referenceJob)); s.Phase != "error" || len(port.moves) != 1 {
		t.Fatal(s, port.moves)
	}
	if s := settle(t, d, d.Manual(`{"action":"bind","corner":"TR"}`)); s.Phase != "error" || s.Bound || len(port.moves) != 1 {
		t.Fatal(s, port.moves)
	}
	if s := settle(t, d, d.Manual(`{"action":"bindPark"}`)); !s.Bound || s.X != 200 || s.Y != 30 || s.LiftReady || len(port.moves) != 1 {
		t.Fatal(s, port.moves)
	}
	if s := settle(t, d, d.ApproachMark(free)); s.Phase != "error" || len(port.moves) != 1 {
		t.Fatal(s, port.moves)
	}
	if free.Allows(sheet.Point{X: 200, Y: 21}) || free.Allows(sheet.UpperRightStop) || free.Allows(sheet.Point{X: 7, Y: 35}) {
		t.Fatal("approach expanded the writing envelope")
	}
}

func TestManualCornerToMarkOneXYMove(t *testing.T) {
	port := &recordingPort{simulatedPort: newSimulator()}
	port.pos = grbl.Position{74.704, -79.398, 0}
	d := NewBrowserService(port, nil)
	t.Cleanup(d.Close)
	settle(t, d, d.ConnectUSB(205, 281))
	for _, cmd := range []manualRequest{
		{Action: "bind", Corner: "TR", Clip: sheet.Clip{Edge: "none"}, Paper: []sheet.Point{{X: 0, Y: 0}, {X: 210, Y: 300}}},
		{Action: "move", X: &sheet.PagePark.X, Y: &sheet.PagePark.Y, Feed: 180},
		{Action: "close"},
	} {
		if err := d.panel.action(cmd); err != nil {
			t.Fatal(err)
		}
	}
	if len(port.moves) != 1 || port.moves[0] != (grbl.Position{61.704, -71.398, 0}) || len(port.feeds) != 1 || port.feeds[0] != "F180" {
		t.Fatal(port.moves, port.feeds)
	}
}

func TestMeasuredMarkRefinementIsOnlyPositiveY(t *testing.T) {
	port := &recordingPort{simulatedPort: newSimulator()}
	port.pos = grbl.Position{61.704, -71.398, 0}
	d := NewBrowserService(port, nil)
	t.Cleanup(d.Close)
	settle(t, d, d.ConnectUSB(205, 281))
	x, y := 200., 27.5
	for _, cmd := range []manualRequest{
		{Action: "bind", X: &x, Y: &y, Clip: sheet.Clip{Edge: "none"}, Paper: []sheet.Point{{X: 0, Y: 0}, {X: 210, Y: 300}}},
		{Action: "move", X: &sheet.PagePark.X, Y: &sheet.PagePark.Y, Feed: 120},
		{Action: "close"},
	} {
		if err := d.panel.action(cmd); err != nil {
			t.Fatal(err)
		}
	}
	if len(port.moves) != 1 || port.moves[0] != (grbl.Position{61.704, -68.898, 0}) || len(port.feeds) != 1 || port.feeds[0] != "F120" {
		t.Fatal(port.moves, port.feeds)
	}
}

func TestParkBindingAndEmptyHolder(t *testing.T) {
	for _, lift := range []float64{-1, 1} {
		port := &recordingPort{simulatedPort: newSimulator()}
		start := grbl.Position{74.704, -79.398, 2}
		port.pos = start
		d := NewBrowserService(port, nil)
		t.Cleanup(d.Close)
		settle(t, d, d.ConnectUSB(205, 281))
		for range 2 {
			before := len(port.moves)
			if s := settle(t, d, d.Manual(`{"action":"bindPark"}`)); s.X != 200 || s.Y != 30 || len(port.moves) != before {
				t.Fatal(s, port.moves)
			}
			settle(t, d, d.ProbePenLift(lift))
			if s := settle(t, d, d.SavePenLift(lift)); !s.LiftReady || port.pos != start || port.moves[before][2] != start[2]-lift {
				t.Fatal(s, port.moves)
			}
			raw := `{"face":"upper",` + trialCircle[1:]
			d.panel.s.contacts["lower"] = -lift
			if s := settle(t, d, d.FitPen(raw, "mount")); s.Phase != "mount" || !s.Down || port.pos[2] != start[2]-lift || len(d.panel.s.contacts) != 0 {
				t.Fatal(s, port.moves)
			}
			here := port.pos
			here[2] = start[2]
			before = len(port.moves)
			if s := settle(t, d, d.FitPen(raw, "detach")); s.Down || port.pos != here || len(port.moves) != before+1 {
				t.Fatal(s, port.moves)
			}
			if s := settle(t, d, d.FitPen(raw, "fitted")); s.Phase != "contact" || port.pos != start {
				t.Fatal(s, port.moves)
			}
			gap := 1.
			if _, err := d.PaperContact("Web Serial", "upper", &gap); err != nil {
				t.Fatal(err)
			}
			if _, err := d.PaperContact("Web Serial", "upper", &gap); err == nil {
				t.Fatal("reused fitting result")
			}
			if n, err := d.PaperContact("Web Serial", "upper", nil); err != nil || n != 1 {
				t.Fatal(n, err)
			}
			before = len(port.moves)
			if s := settle(t, d, d.PrintPage(referenceJob, "standard")); s.Phase != "print" || port.pos != start {
				t.Fatal(s, port.moves)
			}
			wrote := false
			for _, m := range port.moves[before:] {
				if m[2] == start[2]-lift {
					wrote = true
				} else if m[2] != start[2] {
					t.Fatal("extra pressure or lift", m)
				}
			}
			if !wrote {
				t.Fatal("zero relative depth treated as dry run")
			}
			settle(t, d, d.Manual(`{"action":"forget"}`))
		}
	}
}

func TestMountBlocksUnconfirmedMovement(t *testing.T) {
	d, port := readyForContact(t)
	for _, step := range []string{"detach", "fitted"} {
		if s := settle(t, d, d.FitPen(trialCircle, step)); s.Phase != "error" || len(port.moves) > 0 {
			t.Fatal(s, port.moves)
		}
	}
	settle(t, d, d.FitPen(trialCircle, "mount"))
	before := len(port.moves)
	for _, action := range []func() error{
		func() error { return d.FitPen(trialCircle, "fitted") },
		func() error { return d.Park(sheet.Clip{Edge: "none"}) },
		func() error { return d.CheckStart(referenceJob) },
		func() error { return d.PrintPage(referenceJob, "standard") },
		func() error { return d.PreparePaperContact(trialCircle) },
		func() error { return d.FitPen(trialCircle, "detach") },
	} {
		if s := settle(t, d, action()); s.Phase != "error" || len(port.moves) != before {
			t.Fatal(s, port.moves)
		}
	}
	settle(t, d, d.FitPen(trialCircle, "mount"))
	settle(t, d, d.FitPen(trialCircle, "detach"))
	before = len(port.moves)
	if s := settle(t, d, d.FitPen(strings.Replace(trialCircle, "95,", "96,", 1), "fitted")); s.Phase != "error" || len(port.moves) != before {
		t.Fatal(s, port.moves)
	}
}

func TestKnownBoardRebindRequiresNewCalibration(t *testing.T) {
	d, port := readyForContact(t)
	settle(t, d, d.Manual(`{"action":"forget"}`))
	bound := settle(t, d, d.Manual(referenceTR))
	result := settle(t, d, d.PrintPage(referenceJob, "standard"))
	if !bound.Bound || bound.LiftReady || len(d.panel.s.contacts) != 0 || result.Phase != "error" || len(port.moves) != 0 {
		t.Fatalf("rebound liftReady=%t contacts=%v print=%s moves=%v", bound.LiftReady, d.panel.s.contacts, result.Phase, port.moves)
	}
}

func TestCloseStrokesUseSameClearanceAsPark(t *testing.T) {
	d, port := readyForContact(t)
	const job = `{"version":2,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"none","depth":0},"paper":[[30,25],[200,290]],"home":[200,30],"face":"upper","strokes":[[[45,50],[46,55]],[[47,55],[49,55]]]}`
	if s := settle(t, d, d.PrintPage(job, "standard")); s.Phase != "print" {
		t.Fatal(s)
	}
	park := d.panel.origin.Target(sheet.PagePark, -1)
	gap := d.panel.origin.Target(sheet.Point{X: 47, Y: 55}, -1)
	var found bool
	last := d.panel.origin.Work
	for _, move := range port.moves {
		if move == gap {
			found = true
		}
		if move[2] != last[2] && (move[0] != last[0] || move[1] != last[1]) {
			t.Fatal("diagonal Z", last, move)
		}
		last = move
	}
	if !found || port.pos != park {
		t.Fatalf("expected gap %v and park %v, got %v", gap, park, port.moves)
	}
	before := len(port.moves)
	if s := settle(t, d, d.Park(sheet.Clip{Edge: "none"})); s.Phase != "park" || len(port.moves) != before {
		t.Fatal("park was not idempotent", s)
	}
	if port.pos != (grbl.Position{-13, 8, -1}) {
		t.Fatal(port.pos)
	}
}
