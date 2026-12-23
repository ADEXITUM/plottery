package plotter

import (
	"fmt"
	"strings"
	"testing"

	"plottery.local/agent/internal/sheet"
)

func TestWebSessionLimitsAndFaces(t *testing.T) {
	const port = "Web Serial"
	open := func(width float64) (*Service, *movementLog) {
		p := &movementLog{ReadWriteCloser: newSimulator()}
		d := NewBrowserService(p, nil)
		t.Cleanup(d.Close)
		if d.ConnectUSB(10, 10) == nil {
			t.Fatal("unconfirmed limits")
		}
		if s := settle(t, d, d.ConnectUSB(width, 281)); s.Bound || s.LiftReady || s.Port != port || len(p.lines) != 0 {
			t.Fatal(s)
		}
		settle(t, d, d.Manual(`{"action":"bind"}`))
		settle(t, d, d.ProbePenLift(-1))
		if s := settle(t, d, d.SavePenLift(-1)); !s.LiftReady {
			t.Fatal(s)
		}
		return d, p
	}
	d, p := open(205)
	for i, face := range sheet.PaperFaces {
		n := float64(i + 2)
		if got, err := d.PaperContact(port, face, nil); err != nil || got != 0 {
			t.Fatal(got, err)
		}
		if _, err := d.PaperContact(port, face, &n); err == nil {
			t.Fatal("missing probe")
		}
		probe := fmt.Sprintf(`{"face":%q,`, face) + trialCircle[1:]
		if s := settle(t, d, d.PreparePaperContact(probe)); s.Phase != "hover" || s.Down {
			t.Fatal(s)
		}
		if s := settle(t, d, d.ProbePaperContact(probe, n)); s.Phase != "contact" {
			t.Fatal(s)
		}
		other := sheet.PaperFaces[(i+1)%len(sheet.PaperFaces)]
		if _, err := d.PaperContact(port, other, &n); err == nil {
			t.Fatal("wrong face")
		}
		if _, err := d.PaperContact(port, face, &n); err != nil {
			t.Fatal(err)
		}
	}
	for i, face := range sheet.PaperFaces {
		if n, err := d.PaperContact(port, face, nil); err != nil || n != float64(i+2) {
			t.Fatal(n, err)
		}
	}
	settle(t, d, d.Manual(`{"action":"pen"}`))
	before := len(p.lines)
	if s := settle(t, d, d.PrintPage(trialPage, "fast")); s.Phase != "error" || len(p.lines) != before {
		t.Fatal(s)
	}
	settle(t, d, d.Manual(`{"action":"close"}`))
	d, p = open(50)
	before = len(p.lines)
	if s := settle(t, d, d.CheckStart(trialPage)); s.Phase != "error" || !strings.Contains(s.Message, "предела хода") || len(p.lines) != before {
		t.Fatal(s)
	}
	if s := settle(t, d, d.ProbePaperContact(trialCircle, 1)); s.Phase != "error" || len(p.lines) != before {
		t.Fatal(s)
	}
}
