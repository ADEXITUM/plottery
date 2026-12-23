package plotter

import (
	"context"
	"math"
	"testing"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/sheet"
)

type revisionPort struct{ *sheetController }

func (*revisionPort) Close() error { return nil }

func TestCandidateAirTrace(t *testing.T) {
	p := &revisionPort{&sheetController{build: "1.3b.20250911:", pins: "|Pn:XY"}}
	if _, err := bindSheet(context.Background(), p); err == nil {
		t.Fatal("ordinary CLI profile widened")
	}
	d := NewBrowserService(p, nil)
	defer d.Close()
	if s := settle(t, d, d.ConnectUSB(205, 281)); !s.Candidate || s.LiftReady {
		t.Fatal(s)
	}
	manual := func(action string) Status { return settle(t, d, d.Manual(`{"action":"`+action+`"}`)) }
	manual("bind")
	if manual("circle").Phase != "error" || manual("confirmCircle").Phase != "error" || settle(t, d, d.ProbePenLift(-1.1)).Phase != "error" || len(p.moves) != 0 {
		t.Fatal("untested lift", p.moves)
	}
	settle(t, d, d.ProbePenLift(-1))
	if s := settle(t, d, d.SavePenLift(-1)); s.LiftReady || !s.CircleReady || s.CircleDone {
		t.Fatal(s)
	}
	if manual("confirmCircle").Phase != "error" || settle(t, d, d.Park(sheet.Clip{Edge: "none"})).Phase != "error" || len(p.moves) != 2 {
		t.Fatal("accepted without circle")
	}
	if s := manual("circle"); s.LiftReady || !s.CircleDone || len(p.moves) != 36 {
		t.Fatal(s, p.moves)
	}
	if p.moves[2] != (grbl.Position{0, 0, -1}) || p.moves[3] != p.moves[35] {
		t.Fatal(p.moves)
	}
	for _, pt := range p.moves[3:] {
		if pt[2] != -1 || math.Abs(math.Hypot(pt[0]+8, pt[1]-8)-4) > .002 {
			t.Fatal(pt)
		}
	}
	if s := manual("confirmCircle"); !s.LiftReady || s.CircleReady {
		t.Fatal(s)
	}
	if s := manual("forget"); s.LiftReady || s.CircleDone || s.Bound {
		t.Fatal(s)
	}
	if s := manual("close"); s.Candidate || s.LiftReady {
		t.Fatal(s)
	}
}
func TestCandidateNeedsWholeArea(t *testing.T) {
	p := &revisionPort{&sheetController{build: "1.3b.20250911:", pins: "|Pn:XY"}}
	d := NewBrowserService(p, nil)
	defer d.Close()
	settle(t, d, d.ConnectUSB(205, 10))
	settle(t, d, d.Manual(`{"action":"bind"}`))
	settle(t, d, d.ProbePenLift(-1))
	if s := settle(t, d, d.SavePenLift(-1)); !s.CircleReady {
		t.Fatal(s)
	}
	if s := settle(t, d, d.Manual(`{"action":"circle"}`)); s.Phase != "error" || s.CircleDone || len(p.moves) != 2 {
		t.Fatal(s, p.moves)
	}
}
