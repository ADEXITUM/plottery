package plotter

import (
	"io"
	"strings"
	"testing"
	"time"

	"plottery.local/agent/internal/grbl"
)

const leftPage = `{"version":2,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"none","depth":0},"paper":[[15,160],[205,290]],"home":[200,30],"face":"lower","page":{"number":1,"total":3},"strokes":[[[55,185],[56,186]]]}`
const rightPage = `{"version":2,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"none","depth":0},"paper":[[15,30],[205,160]],"home":[200,30],"face":"upper","page":{"number":2,"total":3},"strokes":[[[55,85],[56,86]]]}`

func TestSpreadPreflightAndDepth(t *testing.T) {
	port := &recordingPort{simulatedPort: newSimulator()}
	d := NewBrowserService(port, nil)
	defer d.Close()
	settle(t, d, d.ConnectUSB(205, 281))
	settle(t, d, d.Manual(referenceTR))
	s := d.panel.s
	d.liftReady, s.lift = true, -1
	s.contacts["lower"] = 1
	for _, bad := range []string{leftPage, strings.Replace(rightPage, `"number":2`, `"number":3`, 1), strings.Replace(rightPage, `"number":2`, `"number":2,"single":true`, 1), strings.Replace(rightPage, "205,160", "205,159", 1)} {
		if d.PrintSpread(leftPage, bad, "fast", nil) == nil {
			t.Fatal("bad pair accepted")
		}
	}
	if got := settle(t, d, d.PrintSpread(leftPage, rightPage, "fast", nil)); got.Phase != "error" || len(port.moves) != 0 || !strings.Contains(got.Message, "2") {
		t.Fatal(got)
	}
	s.contacts["upper"] = 1.2
	got := settle(t, d, d.PrintSpread(leftPage, rightPage, "fast", nil))
	if got.Phase != "print" || !got.Spread.LeftParked || !got.TurnPage || got.Page != 2 || got.JobDigest != got.Spread.RightDigest || got.Spread.LeftDigest == got.JobDigest {
		t.Fatal(got)
	}
	var first, second, parks int
	park := d.panel.origin.Target(*d.panel.job.Home, s.lift)
	for _, m := range port.moves {
		if m == park {
			parks++
		}
		if m[2] == 1 {
			first++
		}
		if m[2] == 1.2 {
			if parks != 2 {
				t.Fatal("right before park", port.moves)
			}
			second++
		}
	}
	if parks != 3 || first != 2 || second != 2 {
		t.Fatal(port.moves)
	}
}

type spreadPort struct {
	*simulatedPort
	d     *Service
	pause bool
	lost  bool
}

func (p *spreadPort) Write(b []byte) (int, error) {
	if p.d.Status().Returning && p.d.Status().Face == "lower" && strings.Contains(string(b), "G1 ") {
		if p.lost {
			return 0, io.ErrClosedPipe
		}
		if p.pause {
			p.pause = false
			p.d.SetPaused(p.d.Status().Run, true)
		}
	}
	return p.simulatedPort.Write(b)
}

func TestSpreadStopOrPauseAtPark(t *testing.T) {
	for _, action := range []string{"stop", "disconnect", "resume"} {
		p := &spreadPort{simulatedPort: newSimulator(), pause: true, lost: action == "disconnect"}
		p.pos = grbl.Position{-45, 35, 0}
		d := &Service{open: func(string) (io.ReadWriteCloser, error) { return p, nil }}
		p.d = d
		bindSim(t, d)
		defer d.Close()
		if err := d.PrintSpread(leftPage, rightPage, "fast", nil); err != nil {
			t.Fatal(err)
		}
		until := time.Now().Add(3 * time.Second)
		for d.Status().Busy && !d.Status().Paused && time.Now().Before(until) {
			time.Sleep(time.Millisecond)
		}
		state := d.Status()
		if !p.lost && (!state.Paused || !state.Spread.LeftParked) {
			t.Fatal(state)
		}
		if action == "stop" {
			d.StopMotion()
		} else if action == "resume" {
			if err := d.SetPaused(state.Run, false); err != nil {
				t.Fatal(err)
			}
		}
		final := settle(t, d, nil)
		if action == "resume" {
			if final.Page != 2 || !final.TurnPage {
				t.Fatal(final)
			}
		} else if final.Page != 1 || final.Phase == "print" || d.SetPaused(state.Run, false) == nil {
			t.Fatal(final)
		}
	}
}
