package plotter

import "testing"

func TestWebSerialTrialRequiresCalibrationAndFreshCircle(t *testing.T) {
	trial := NewSerialTrial(newSimulator())
	defer trial.Close()
	run := func(action string, value float64) Status {
		t.Helper()
		s := settle(t, trial.service, trial.Run(action, value))
		if s.Phase == "error" || s.Simulated {
			t.Fatal(action, s)
		}
		return s
	}
	reject := func(action string) {
		t.Helper()
		if err := trial.Run(action, 1); err == nil {
			t.Fatalf("accepted unexpected %s", action)
		}
	}
	reject("print")
	if run("connect", 0).Bound {
		t.Fatal("inherited a position")
	}
	reject("circle")
	reject("lift")
	run("bind", 0)
	reject("confirm")
	run("lift", -1.5)
	reject("print")
	reject("circle")
	run("confirm", 0)
	reject("print")
	reject("circle-invalid")
	if trial.Run("circle", 0) == nil {
		t.Fatal("accepted zero depth")
	}
	if s := run("circle", 2); s.X != 200 || s.Y != 30 || s.Down {
		t.Fatal(s)
	}
	s := run("print", 0)
	if s.Sent != 3 || s.AcceptedMoves != s.TotalMoves || s.TotalMoves == 0 || s.Down || s.X != 200 || s.Y != 30 {
		t.Fatal(s)
	}
	reject("print")
}
