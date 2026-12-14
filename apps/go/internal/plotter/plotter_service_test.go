package plotter

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"math"
	"os"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

func (d *Service) connect(name string) error {
	return d.Connect(name, "")
}

func settle(t *testing.T, d *Service, err error) Status {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
	d.mu.Lock()
	done := d.done
	d.mu.Unlock()
	if done != nil {
		select {
		case <-done:
		case <-time.After(10 * time.Second):
			t.Fatal("operation timed out")
		}
	}
	return d.Status()
}

func bindSim(t *testing.T, d *Service) {
	t.Helper()
	if s := settle(t, d, d.connect(simulatorName)); s.Port != simulatorName || !s.Simulated || !s.Bound || s.Checked {
		t.Fatal(s)
	}
}

func TestDesktopPrintAndPark(t *testing.T) {
	d := &Service{open: openPlotter}
	bindSim(t, d)
	if err := d.Manual(`{"action":"bind","corner":"TL"}`); err == nil {
		t.Fatal("unexpected second reference corner")
	}
	const job = `{"version":2,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"left","depth":23},"paper":[[30,25],[200,290]],"home":[200,30],"face":"lower","page":{"number":2,"total":3},"strokes":[[[45,50],[46,55]],[[48,54],[50,52]]]}`
	if s := d.Status(); s.X == sheet.DesktopPark.X && s.Y == sheet.DesktopPark.Y {
		t.Fatal("expected off-park simulator start", s)
	}
	if s := settle(t, d, d.PrintPage(job, "standard")); s.X != 200 || s.Y != 30 || !s.Bound || s.Checked || s.Sent != 2 || s.Page != 2 || s.Pages != 3 || s.Face != "lower" || !strings.Contains(s.Message, "парковка") {
		t.Fatal(s)
	}
	ordered := eventsInOrder(d.Status().OperationLog, "Виртуальный контроллер", "Печать страницы 2 из 3", "Исходная точка", "Начало штриха", "Последний штрих X50.00 Y52.00", "Штрихов 2 из 2", "парковка X200 Y30 подтверждена")
	if !ordered {
		t.Fatal(d.Status().OperationLog)
	}
	if got := d.port.(*simulatedPort).pos; got != (grbl.Position{}) {
		t.Fatal("unexpected final WPos", got)
	}
}

// Fault injection is confined to this in-memory serial endpoint.
type unplugPort struct {
	*simulatedPort
	unplug atomic.Bool
}

func (p *unplugPort) Read(b []byte) (int, error) {
	if p.unplug.Load() {
		return 0, io.ErrClosedPipe
	}
	return p.simulatedPort.Read(b)
}
func (p *unplugPort) Write(b []byte) (int, error) {
	if p.unplug.Load() {
		return 0, io.ErrClosedPipe
	}
	return p.simulatedPort.Write(b)
}

func TestDesktopAbortAndReconnect(t *testing.T) {
	raw, err := os.ReadFile("../../../../tests/plotter/jobs/text-lower.plottery.json")
	if err != nil {
		t.Fatal(err)
	}
	// The fixture is a historical CLI job. Print its strokes with the desktop parking point.
	var job map[string]json.RawMessage
	if err = json.Unmarshal(raw, &job); err != nil {
		t.Fatal(err)
	}
	job["home"] = json.RawMessage(`[200,30]`)
	raw, err = json.Marshal(job)
	if err != nil {
		t.Fatal(err)
	}
	for _, mode := range []string{"stop", "unplug"} {
		t.Run(mode, func(t *testing.T) {
			var port *unplugPort
			d := &Service{open: func(string) (io.ReadWriteCloser, error) {
				port = &unplugPort{simulatedPort: newSimulator()}
				return port, nil
			}}
			bindSim(t, d)
			if s := settle(t, d, d.CheckStart(string(raw))); !s.Checked {
				t.Fatal(s)
			}
			if err := d.PrintPage(string(raw), "standard"); err != nil {
				t.Fatal(err)
			}
			end := time.Now().Add(3 * time.Second)
			for d.Status().Sent == 0 && time.Now().Before(end) {
				time.Sleep(5 * time.Millisecond)
			}
			if s := d.Status(); !s.Busy || s.Sent == 0 || s.Sent >= s.Strokes {
				t.Fatal(s)
			}
			if d.PrintPage(string(raw), "standard") == nil {
				t.Fatal("accepted second concurrent print")
			}
			if mode == "stop" {
				d.StopMotion()
			} else {
				port.unplug.Store(true)
			}
			s := settle(t, d, nil)
			if s.Checked || s.Sent >= s.Strokes {
				t.Fatal(s)
			}
			if mode == "stop" {
				if s.Phase != "stopped" || !s.Bound || port.closed || len(port.targets) != 0 {
					t.Fatal("stop did not preserve verified reference", s)
				}
			} else {
				if s.Phase != "error" || s.Bound || !port.closed {
					t.Fatal(s)
				}
				bindSim(t, d)
			}
			const small = `{"version":2,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"left","depth":23},"paper":[[30,25],[200,290]],"home":[200,30],"face":"lower","strokes":[[[45,50],[46,55]]]}`
			if s := settle(t, d, d.PrintPage(small, "standard")); s.Phase != "print" || s.X != 200 || s.Y != 30 || s.Down {
				t.Fatal("direct print from stopped position", s)
			}
		})
	}
}

func TestDesktopBusyAndIdleDisconnect(t *testing.T) {
	d := &Service{open: func(string) (io.ReadWriteCloser, error) { return nil, errors.New("порт занят") }}
	if s := settle(t, d, d.connect("COM3")); s.Port != "" || s.Phase != "error" {
		t.Fatal(s)
	}
	port := &unplugPort{simulatedPort: newSimulator()}
	d.open = func(string) (io.ReadWriteCloser, error) { return port, nil }
	bindSim(t, d)
	port.unplug.Store(true)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go d.Monitor(ctx)
	end := time.Now().Add(3 * time.Second)
	for d.Status().Bound && time.Now().Before(end) {
		time.Sleep(10 * time.Millisecond)
	}
	if s := d.Status(); s.Bound || s.Port != "" || s.Phase != "error" {
		t.Fatal(s)
	}
}

type recordingPort struct {
	*simulatedPort
	moves []grbl.Position
	feeds []string
}

func TestRepeatFromParkFollowsSameStrokesAndReturnsRaised(t *testing.T) {
	port := &recordingPort{simulatedPort: newSimulator()}
	d := &Service{open: func(string) (io.ReadWriteCloser, error) { return port, nil }}
	bindSim(t, d)
	const job = `{"version":2,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"none","depth":0},"paper":[[9,147.5],[210,310.5]],"home":[200,30],"face":"lower","strokes":[[[21,289],[22,283]]]}`
	var first []grbl.Position
	for i := 0; i < 2; i++ {
		port.moves = nil
		s := settle(t, d, d.PrintPage(job, "standard"))
		if s.Phase != "print" || s.Down || port.pos != (grbl.Position{}) {
			t.Fatal(s, port.pos)
		}
		if i == 0 {
			first = slices.Clone(port.moves)
		} else if !slices.Equal(first, port.moves) {
			t.Fatalf("repeat differs: %v; %v", first, port.moves)
		}
		tail := []grbl.Position{{-178, 253, 2}, {-178, 253, 0}, {-178, 253, -1}, {0, 0, -1}, {0, 0, 0}}
		if len(port.moves) < len(tail) || !slices.Equal(port.moves[len(port.moves)-len(tail):], tail) {
			t.Fatal(port.moves)
		}
	}
}

type rejectReturnMove struct {
	*simulatedPort
	driver *Service
}

func (p *rejectReturnMove) Write(b []byte) (int, error) {
	if p.driver.Status().Returning && strings.Contains(string(b), "G1 ") {
		return 0, errors.New("return move failed")
	}
	return p.simulatedPort.Write(b)
}

func TestFinishedStrokesDoNotConfirmFailedParking(t *testing.T) {
	d := &Service{}
	d.open = func(string) (io.ReadWriteCloser, error) { return &rejectReturnMove{newSimulator(), d}, nil }
	bindSim(t, d)
	right := strings.Replace(referenceJob, `"strokes":`, `"page":{"number":1,"total":2},"strokes":`, 1)
	s := settle(t, d, d.PrintPage(right, "standard"))
	if s.Phase != "error" || s.TurnPage || s.Bound || s.Sent != s.Strokes || s.Sent == 0 ||
		!eventsInOrder(s.OperationLog, "Последний штрих", "возврат в парковку не подтверждён") || strings.Contains(s.OperationLog, "Печать завершена") {
		t.Fatal(s)
	}
}

func TestSpreadTurnAfterParking(t *testing.T) {
	signals := make(chan struct{}, 8)
	d := &Service{open: openPlotter, notifyPageTurn: func() { signals <- struct{}{} }}
	bindSim(t, d)
	for _, step := range []struct {
		face, page  string
		print, turn bool
	}{
		{"lower", `"number":1,"total":3`, true, false},
		{"upper", `"number":2,"total":3`, false, false},
		{"upper", `"number":2,"total":3,"single":true`, true, false},
		{"upper", `"number":2,"total":3`, true, true},
		{"lower", `"number":3,"total":3`, true, false},
		{"upright-right", `"number":1,"total":2`, true, true},
		{"upper", `"number":2,"total":2`, true, false},
		{"", `"number":1,"total":2`, true, false},
		{"", `"number":1,"total":2,"side":"right"`, true, true},
	} {
		job := strings.Replace(referenceJob, `"face":"upper"`, `"face":"`+step.face+`","page":{`+step.page+`}`, 1)
		s := settle(t, d, d.startPage(job, step.print, "standard"))
		single := strings.Contains(step.page, `"single":true`)
		if s.SinglePage != single || (single && (s.Page != 2 || s.Pages != 3)) {
			t.Fatal(step, s)
		}
		if s.Phase == "error" || s.TurnPage != step.turn || s.Busy || (step.print && (s.Down || s.X != sheet.DesktopPark.X || s.Y != sheet.DesktopPark.Y)) {
			t.Fatal(step, s)
		}
		if step.print {
			select {
			case <-signals:
			case <-time.After(time.Second):
				t.Fatal("missing completion cue", step)
			}
			d.AcknowledgePage(s.Run)
			if d.Status().Reminder {
				t.Fatal("could not silence reminder")
			}
		}
	}
	select {
	case <-signals:
		t.Fatal("unexpected page turn cue")
	case <-time.After(25 * time.Millisecond):
	}
}

func TestMacSerialProfile(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	const port = "/dev/cu.wchusbserial-A10"
	for _, invalid := range []string{"/dev/tty", "/dev/cu.x/other", "/dev/cu.", "../cu.test", "/dev/cu.x\n"} {
		if savedPortName(invalid) {
			t.Fatal("accepted invalid port", invalid)
		}
	}
	base, err := penSettingFor(port)
	if err != nil {
		t.Fatal(err)
	}
	lift := penSetting(strings.TrimSuffix(string(base), ".depth-mm") + ".lift-mm")
	if err = lift.save(-1.5); err != nil {
		t.Fatal(err)
	}
	ports, err := SavedPorts()
	if err != nil || !slices.Equal(ports, []string{port}) {
		t.Fatal(ports, err)
	}
	_, path, err := loadCorners(port)
	if err != nil || !strings.Contains(path, "wchusbserial-A10") {
		t.Fatal(path, err)
	}
}

func TestDesktopCalibratesPenFromFreshProfile(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	const name = "COM12"
	port := &recordingPort{simulatedPort: newSimulator()}
	d := &Service{open: func(string) (io.ReadWriteCloser, error) { return port, nil }}
	if s := settle(t, d, d.connect(name)); s.LiftReady || s.Bound {
		t.Fatal(s)
	}
	settle(t, d, d.Manual(referenceTR))
	start := d.panel.s.current
	if s := settle(t, d, d.SavePenLift(-1.5)); s.LiftReady || s.Phase != "error" {
		t.Fatal("saved untested lift", s)
	}
	if s := settle(t, d, d.ProbePenLift(-1.5)); s.LiftReady || s.LiftTrial != -1.5 {
		t.Fatal("probe was saved before confirmation", s)
	}
	if s := settle(t, d, d.ProbePenLift(1.5)); s.LiftTrial != 1.5 {
		t.Fatal(s)
	}
	up, down := start, start
	up[2], down[2] = start[2]+1.5, start[2]-1.5
	if !slices.Equal(port.moves, []grbl.Position{down, start, up, start}) {
		t.Fatal("probe must return at the same XY after each trial", port.moves)
	}
	if s := settle(t, d, d.SavePenLift(-1.5)); s.LiftReady || s.Phase != "error" {
		t.Fatal("confirmation accepted a superseded trial", s)
	}
	base, err := penSettingFor(name)
	if err != nil {
		t.Fatal(err)
	}
	if err := base.forFace("lower").save(2); err != nil {
		t.Fatal(err)
	}
	if s := settle(t, d, d.SavePenLift(1.5)); !s.LiftReady || s.LiftTrial != 0 || s.Down {
		t.Fatal(s)
	}
	if v, err := base.forFace("lower").load(); err != nil || v != 0 {
		t.Fatal("incompatible contact was retained", v, err)
	}
	before := len(port.moves)
	if s := settle(t, d, d.PrintPage(referenceJob, "standard")); s.Phase != "error" || len(port.moves) != before {
		t.Fatal("print started without paper contact", s)
	}
	distance := 2.0
	if _, err := d.PaperContact(name, "upper", &distance); err != nil {
		t.Fatal(err)
	}
	if v, err := base.forFace("upper").load(); err != nil || v != -distance || len(port.moves) != before {
		t.Fatal("contact must use the opposite direction and avoid motion", v, err)
	}
	if s := settle(t, d, d.CheckStart(referenceJob)); !s.Checked || s.Down {
		t.Fatal(s)
	}
	if s := settle(t, d, d.PrintPage(referenceJob, "standard")); s.Phase != "print" || s.Down || s.X != sheet.DesktopPark.X || s.Y != sheet.DesktopPark.Y {
		t.Fatal(s)
	}
}

type liftProbePort struct {
	*simulatedPort
	started chan struct{}
}

func (p *liftProbePort) Write(b []byte) (int, error) {
	n, err := p.simulatedPort.Write(b)
	if err == nil && strings.Contains(string(b), "G1 ") {
		select {
		case p.started <- struct{}{}:
		default:
		}
	}
	return n, err
}

func TestDesktopStoppedLiftDiscardsTrialAndReference(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	port := &liftProbePort{simulatedPort: newSimulator(), started: make(chan struct{}, 1)}
	d := &Service{open: func(string) (io.ReadWriteCloser, error) { return port, nil }}
	settle(t, d, d.connect("COM12"))
	settle(t, d, d.Manual(referenceTR))
	if err := d.ProbePenLift(-1.5); err != nil {
		t.Fatal(err)
	}
	select {
	case <-port.started:
	case <-time.After(3 * time.Second):
		t.Fatal("probe did not begin")
	}
	d.StopMotion()
	if s := settle(t, d, nil); s.Phase != "liftStopped" || s.LiftReady || s.LiftTrial != 0 || s.Bound || s.Port != "" {
		t.Fatal(s)
	}
	if file, _ := restingFile(); file == "" {
		t.Fatal("missing test settings directory")
	} else if _, err := os.Stat(file); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("interrupted probe left a rest position", err)
	}
}

func (p *recordingPort) Write(b []byte) (int, error) {
	n, err := p.simulatedPort.Write(b)
	if err == nil && strings.Contains(string(b), "G1 ") {
		p.moves = append(p.moves, p.targets[len(p.targets)-1])
		for _, word := range strings.Fields(string(b)) {
			if strings.HasPrefix(word, "F") {
				p.feeds = append(p.feeds, word)
			}
		}
	}
	return n, err
}

func TestDesktopPrintSpeedOnWire(t *testing.T) {
	const job = `{"version":2,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"none","depth":0},"paper":[[30,25],[200,290]],"home":[200,30],"strokes":[[[45,50],[46,55]]]}`
	port := &recordingPort{simulatedPort: newSimulator()}
	d := &Service{open: func(string) (io.ReadWriteCloser, error) { return port, nil }}
	bindSim(t, d)
	if err := d.PrintPage(job, "unknown"); err == nil || len(port.moves) != 0 {
		t.Fatal("invalid profile accepted")
	}
	for _, tc := range []struct {
		speed string
		want  []string
	}{
		{"fast", []string{"F5000", "F1200"}},
		{"standard", []string{"F3000", "F1800", "F600"}},
	} {
		port.feeds = nil
		if s := settle(t, d, d.PrintPage(job, tc.speed)); s.Phase != "print" || s.Sent != 1 || s.Down || s.X != sheet.DesktopPark.X || s.Y != sheet.DesktopPark.Y {
			t.Fatal(s)
		}
		for _, want := range tc.want {
			if !slices.Contains(port.feeds, want) {
				t.Fatalf("%s missing %s in %v", tc.speed, want, port.feeds)
			}
		}
		for _, feed := range port.feeds {
			if !slices.Contains(tc.want, feed) {
				t.Fatalf("unexpected %s in %s", feed, tc.speed)
			}
		}
	}
}

func TestDesktopSamePlotterOnNewPort(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	settings, err := penSettingFor("COM3")
	if err != nil {
		t.Fatal(err)
	}
	if err = settings.forFace("upper").save(2); err != nil {
		t.Fatal(err)
	}
	lift := penSetting(strings.TrimSuffix(string(settings), ".depth-mm") + ".lift-mm")
	if err = lift.save(-1); err != nil {
		t.Fatal(err)
	}
	ports, err := SavedPorts()
	if err != nil || len(ports) != 1 || ports[0] != "COM3" {
		t.Fatal(ports, err)
	}
	port := &recordingPort{simulatedPort: newSimulator()}
	d := &Service{open: func(name string) (io.ReadWriteCloser, error) {
		if name != "COM12" {
			return nil, errors.New("wrong physical port")
		}
		return port, nil
	}}
	if s := settle(t, d, d.Connect("COM12", "COM3")); s.Port != "COM12" || s.Bound || s.Simulated {
		t.Fatal(s)
	}
	if s := settle(t, d, d.Manual(`{"action":"bind","corner":"TR","clip":{"edge":"left","depth":23},"paper":[[30,25],[200,290]]}`)); !s.Bound {
		t.Fatal(s)
	}
	if len(port.moves) != 0 {
		t.Fatal("connection or binding moved the pen", port.moves)
	}
	if d.Manual(`{"action":"move","x":65,"y":65}`) == nil {
		t.Fatal("desktop accepted a manual move")
	}
	const job = `{"version":2,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"left","depth":23},"paper":[[30,25],[200,290]],"home":[200,30],"face":"upper","strokes":[[[45,50],[46,55]]]}`
	if s := settle(t, d, d.CheckStart(job)); !s.Checked {
		t.Fatal(s)
	}
	want := []grbl.Position{{0, 0, -1}, {-168, 28, -1}}
	if !slices.Equal(port.moves, want) {
		t.Fatal("preview must lift, go directly to the first point and hold clearance", port.moves)
	}

	if s := settle(t, d, d.PrintPage(job, "standard")); s.Phase == "error" || s.X != 200 || s.Y != 30 {
		t.Fatal(s)
	}
	if s := settle(t, d, d.Manual(`{"action":"close"}`)); s.Port != "" || s.Strokes != 0 {
		t.Fatal(s)
	}
	// Unexpected coordinates invalidate the previous position. Rebind only at the upper-right stop.
	port = &recordingPort{simulatedPort: newSimulator()}
	port.pos = grbl.Position{73, 11, 0}
	settle(t, d, d.Connect("COM12", "COM3"))
	if d.Manual(`{"action":"bind","corner":"park"}`) == nil || d.Manual(`{"action":"bind","x":200,"y":30}`) == nil {
		t.Fatal("accepted an alternate calibration point")
	}
	if s := settle(t, d, d.Manual(`{"action":"bind"}`)); !s.Bound || s.X != sheet.UpperRightStop.X || s.Y != sheet.UpperRightStop.Y || len(port.moves) != 0 {
		t.Fatal(s, port.moves)
	}
	if s := settle(t, d, d.CheckStart(job)); !s.Checked {
		t.Fatal(s)
	}
	if s := settle(t, d, d.PrintPage(job, "standard")); s.Phase != "print" || port.pos != (grbl.Position{60, 19, 0}) {
		t.Fatal(s, port.pos)
	}
	d.StopMotion()
	if s := d.Status(); s.Phase != "print" || !s.Bound {
		t.Fatal("idle stop changed completed job", s)
	}
}

func eventsInOrder(value string, events ...string) bool {
	for _, event := range events {
		_, tail, found := strings.Cut(value, event)
		if !found {
			return false
		}
		value = tail
	}
	return true
}

func TestDesktopStopOnlyActiveMotion(t *testing.T) {
	d := &Service{open: openPlotter}
	bindSim(t, d)
	d.StopMotion()
	if s := d.Status(); s.Phase != "connect" || !s.Bound {
		t.Fatal(s)
	}
	const job = `{"version":2,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"left","depth":23},"paper":[[30,25],[200,290]],"home":[200,30],"face":"lower","strokes":[[[45,50],[46,55]]]}`
	if err := d.CheckStart(job); err != nil {
		t.Fatal(err)
	}
	d.StopMotion()
	if s := settle(t, d, nil); s.Phase != "previewStopped" || !s.Bound || strings.Contains(s.Message, "Очередь печати") {
		t.Fatal(s)
	}
}

const referenceJob = `{"version":2,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"left","depth":23},"paper":[[30,25],[200,290]],"home":[200,30],"face":"upper","strokes":[[[45,50],[46,55]]]}`

func TestPaperContactTrialDrawsOnlyCircleAndParks(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	base, _ := penSettingFor("COM12")
	lift := penSetting(strings.TrimSuffix(string(base), ".depth-mm") + ".lift-mm")
	if err := lift.save(-1); err != nil {
		t.Fatal(err)
	}
	port := &recordingPort{simulatedPort: newSimulator()}
	d := &Service{open: func(string) (io.ReadWriteCloser, error) { return port, nil }}
	settle(t, d, d.connect("COM12"))
	settle(t, d, d.Manual(`{"action":"bind"}`))
	const geometry = `,"paper":[[0,11.5],[210,308.5]],"inkTop":24.5,"clip":{"edge":"none","depth":0}}`
	if err := d.ProbePaperContact(`{"center":[8.5,280]`+geometry, 1.4); err == nil || len(port.moves) != 0 {
		t.Fatal("accepted a circle extending outside pen reach", err, port.moves)
	}
	if err := d.ProbePaperContact(`{"center":[13,25]`+geometry, 1.4); err == nil || len(port.moves) != 0 {
		t.Fatal("accepted a circle inside the measured A4 blind strip", err, port.moves)
	}
	const probe = `{"center":[13,295]` + geometry
	start := d.panel.origin
	status := settle(t, d, d.ProbePaperContact(probe, 1.4))
	if status.Phase != "contact" || !status.Bound || status.Down || status.TurnPage ||
		status.X != sheet.DesktopPark.X || status.Y != sheet.DesktopPark.Y || port.pos != start.Target(sheet.DesktopPark, 0) {
		t.Fatal(status, port.pos)
	}
	center := start.Target(sheet.Point{X: 13, Y: 295}, 1.4)
	var ink []grbl.Position
	for _, move := range port.moves {
		if move[2] != center[2] {
			continue
		}
		if radius := math.Hypot(move[0]-center[0], move[1]-center[1]); math.Abs(radius-1) > .002 {
			t.Fatal("unexpected move with pen down", move)
		}
		ink = append(ink, move)
	}
	if len(ink) != 17 || ink[0] != ink[len(ink)-1] {
		t.Fatal("circle did not close", ink)
	}
	if loose, err := d.PaperContact("COM12", "", nil); err != nil || loose != 0 {
		t.Fatal("trial must not save a contact measurement", loose, err)
	}
}

func TestUprightNotebookContactAndOldPosition(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	base, _ := penSettingFor("COM12")
	if err := base.forFace("lower").save(2); err != nil {
		t.Fatal(err)
	}
	lift := penSetting(strings.TrimSuffix(string(base), ".depth-mm") + ".lift-mm")
	if err := lift.save(-1); err != nil {
		t.Fatal(err)
	}
	path, _ := restingFile()
	if err := os.WriteFile(path, []byte(`{"version":1,"port":"COM12","table":[216,22,0],"work":[0,0,0]}`), 0600); err != nil {
		t.Fatal(err)
	}
	port := &recordingPort{simulatedPort: newSimulator()}
	d := &Service{open: func(string) (io.ReadWriteCloser, error) { return port, nil }}
	if s := settle(t, d, d.connect("COM12")); s.Bound || len(port.moves) != 0 {
		t.Fatal("restored the old table origin", s)
	}
	settle(t, d, d.Manual(`{"action":"bind"}`))
	for i, face := range []string{"upright-left", "upright-right"} {
		job := strings.Replace(referenceJob, `"upper"`, `"`+face+`"`, 1)
		before := len(port.moves)
		if s := settle(t, d, d.PrintPage(job, "standard")); s.Phase != "error" || len(port.moves) != before {
			t.Fatal("inherited an unrelated contact", s)
		}
		depth := 0.6 + float64(i)
		if _, err := d.PaperContact("COM12", face, &depth); err != nil {
			t.Fatal(err)
		}
		if saved, err := d.PaperContact("COM12", face, nil); err != nil || saved != depth || len(port.moves) != before {
			t.Fatal("saving contact moved the pen or lost the setting", saved, err)
		}
		if s := settle(t, d, d.CheckStart(job)); !s.Checked || s.Down {
			t.Fatal(s)
		}
		if s := settle(t, d, d.PrintPage(job, "standard")); s.Phase != "print" || s.Face != face || s.Down || s.X != sheet.DesktopPark.X || s.Y != sheet.DesktopPark.Y {
			t.Fatal(s)
		}
	}
}

const referenceTR = `{"action":"bind","corner":"TR","clip":{"edge":"left","depth":23},"paper":[[30,25],[200,290]]}`

func TestRetainedPhysicalPositionAcrossPowerAndApplicationRestarts(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	depth, _ := penSettingFor("COM12")
	if err := depth.forFace("upper").save(2); err != nil {
		t.Fatal(err)
	}
	lift := penSetting(strings.TrimSuffix(string(depth), ".depth-mm") + ".lift-mm")
	if err := lift.save(-1); err != nil {
		t.Fatal(err)
	}
	var port *recordingPort
	open := func(string) (io.ReadWriteCloser, error) { return port, nil }
	setup := func(at grbl.Position) *Service {
		port = &recordingPort{simulatedPort: newSimulator()}
		port.pos = at
		d := &Service{open: open}
		settle(t, d, d.connect("COM12"))
		return d
	}
	d := setup(grbl.Position{42, -30, 0})
	if d.Status().Bound || len(port.moves) > 0 {
		t.Fatal("assumed a physical origin on first use")
	}
	if s := settle(t, d, d.PrintPage(referenceJob, "standard")); s.Phase != "error" || len(port.moves) > 0 {
		t.Fatal("unknown origin accepted", s)
	}
	settle(t, d, d.Manual(`{"action":"bind"}`))
	settle(t, d, d.Manual(`{"action":"close"}`))
	d = setup(grbl.Position{42, -30, 0})
	if s := d.Status(); !s.Bound || s.X != sheet.UpperRightStop.X || s.Y != sheet.UpperRightStop.Y || len(port.moves) != 0 {
		t.Fatal("first reference must survive reconnect without motion", s, port.moves)
	}
	if s := settle(t, d, d.PrintPage(referenceJob, "standard")); s.Phase != "print" || port.pos != (grbl.Position{29, -22, 0}) {
		t.Fatal(s, port.pos)
	}
	settle(t, d, d.Manual(`{"action":"close"}`))
	d = setup(grbl.Position{}) // same parked carriage after the controller zeroed WPos
	if s := d.Status(); !s.Bound || s.X != 200 || s.Y != 30 || len(port.moves) > 0 {
		t.Fatal("did not restore parked carriage", s)
	}
	settle(t, d, d.CheckStart(referenceJob))
	if s := d.Status(); s.X != 45 || s.Y != 50 {
		t.Fatal(s)
	}
	settle(t, d, d.Manual(`{"action":"close"}`))
	d = setup(grbl.Position{}) // restarted with pen still at the first stroke
	if s := d.Status(); !s.Bound || s.X != 45 || s.Y != 50 || s.Checked {
		t.Fatal("assumed parked at restart", s)
	}
	if s := settle(t, d, d.PrintPage(referenceJob, "standard")); s.Phase != "print" || port.pos != (grbl.Position{155, -20, 1}) {
		t.Fatal(s, port.pos)
	}
	want := []grbl.Position{{155, -20, 0}, {155, -20, 1}}
	if len(port.moves) < len(want) {
		t.Fatal(port.moves)
	}
	for i := range want {
		if port.moves[i] != want[i] {
			t.Fatal("missing raised route through park", port.moves)
		}
	}
	settle(t, d, d.Manual(`{"action":"close"}`))
	d = setup(grbl.Position{77, 99, 0})
	if s := d.Status(); s.Bound || len(port.moves) > 0 {
		t.Fatal("unexplained WPos change accepted", s)
	}
}

type dropOnFirstMove struct {
	*unplugPort
	armed bool
}

func (p *dropOnFirstMove) Write(b []byte) (int, error) {
	n, err := p.unplugPort.Write(b)
	if p.armed && err == nil && strings.Contains(string(b), "G1 ") {
		p.unplug.Store(true)
	}
	return n, err
}

func TestNoPreviousReferenceAfterUnpluggingDuringMotion(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	base, _ := penSettingFor("COM12")
	lift := penSetting(strings.TrimSuffix(string(base), ".depth-mm") + ".lift-mm")
	if err := lift.save(-1); err != nil {
		t.Fatal(err)
	}
	port := &dropOnFirstMove{unplugPort: &unplugPort{simulatedPort: newSimulator()}}
	d := &Service{open: func(string) (io.ReadWriteCloser, error) { return port, nil }}
	settle(t, d, d.connect("COM12"))
	settle(t, d, d.Manual(referenceTR))
	file, _ := restingFile()
	if _, err := os.Stat(file); err != nil {
		t.Fatal(err)
	}
	port.armed = true
	if s := settle(t, d, d.CheckStart(referenceJob)); s.Phase != "error" || s.Bound || !port.unplug.Load() {
		t.Fatal(s)
	}
	if _, err := os.Stat(file); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("stale reference", err)
	}
	port = &dropOnFirstMove{unplugPort: &unplugPort{simulatedPort: newSimulator()}}
	if s := settle(t, d, d.connect("COM12")); s.Bound {
		t.Fatal("lost position restored", s)
	}
}

func TestRestartLiftsBeforeHorizontalTravelAfterStoppedInkStroke(t *testing.T) {
	port := &recordingPort{simulatedPort: newSimulator()}
	d := &Service{open: func(string) (io.ReadWriteCloser, error) { return port, nil }}
	bindSim(t, d)
	p := d.panel
	p.s.lift = -1
	port.pos = grbl.Position{-155, 20, 2}
	p.s.current = grbl.Position{-155, 20, 0}
	p.s.cancelledMoves = []motion.Block{{Target: port.pos}}
	if !d.recoverStop(port.pos) || !p.down {
		t.Fatal("could not establish the stopped pen height")
	}
	if len(port.moves) != 0 {
		t.Fatal("stop moved the pen")
	}
	if s := settle(t, d, d.PrintPage(referenceJob, "standard")); s.Phase != "print" || s.Down {
		t.Fatal(s)
	}
	if len(port.moves) < 3 || port.moves[0] != (grbl.Position{-155, 20, -1}) || port.moves[1] != (grbl.Position{0, 0, -1}) {
		t.Fatal("XY before lift or missed park", port.moves)
	}
}

type resetMovesOrigin struct{ *simulatedPort }

func (p *resetMovesOrigin) Write(b []byte) (int, error) {
	n, err := p.simulatedPort.Write(b)
	if string(b) == "\x18" {
		p.pos[0] += 15
	}
	return n, err
}
func TestChangedReferenceDuringStopIsNotReused(t *testing.T) {
	p := &resetMovesOrigin{newSimulator()}
	d := &Service{open: func(string) (io.ReadWriteCloser, error) { return p, nil }}
	bindSim(t, d)
	if err := d.PrintPage(referenceJob, "standard"); err != nil {
		t.Fatal(err)
	}
	d.StopMotion()
	if s := settle(t, d, nil); s.Bound || s.Port != "" || !p.closed {
		t.Fatal("unverified frame reused", s)
	}
}

func TestForeignPlotterCannotInheritRestingPosition(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	id := "usb-one"
	d := &Service{identify: func(string) string { return id }, open: func(string) (io.ReadWriteCloser, error) { return newSimulator(), nil }}
	settle(t, d, d.connect("COM3"))
	settle(t, d, d.Manual(referenceTR))
	settle(t, d, d.Manual(`{"action":"close"}`))
	id = "usb-two"
	if s := settle(t, d, d.connect("COM3")); s.Bound {
		t.Fatal("replaced device inherited position", s)
	}
}

func TestDesktopParkingIsIndependentOfPage(t *testing.T) {
	port := &recordingPort{simulatedPort: newSimulator()}
	port.pos = grbl.Position{-45, 35, 0}
	d := &Service{open: func(string) (io.ReadWriteCloser, error) { return port, nil }}
	clip := sheet.Clip{Edge: "left", Depth: 23}
	if s := settle(t, d, d.Park(clip)); s.Phase != "error" || len(port.moves) != 0 {
		t.Fatal("unknown reference accepted", s)
	}
	bindSim(t, d)
	if s := settle(t, d, d.Park(sheet.Clip{Edge: "right", Depth: 25})); s.Phase != "error" || len(port.moves) != 0 {
		t.Fatal("blocked parking accepted", s)
	}
	if s := settle(t, d, d.Park(clip)); s.Phase != "park" || s.X != 200 || s.Y != 30 || s.Checked || s.Sent != 0 || s.Down {
		t.Fatal(s)
	}
	want := []grbl.Position{{-45, 35, -1}, {0, 0, -1}}
	if !slices.Equal(port.moves, want) {
		t.Fatal("park must stay at the raised destination", port.moves)
	}
	if s := settle(t, d, d.Park(clip)); s.Phase != "park" || !slices.Equal(port.moves, want) {
		t.Fatal("moving when already parked", s, port.moves)
	}
}

func TestDesktopParkRejectsLiftTowardsPaper(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	port := &recordingPort{simulatedPort: newSimulator()}
	d := &Service{open: func(string) (io.ReadWriteCloser, error) { return port, nil }}
	settle(t, d, d.connect("COM12"))
	settle(t, d, d.Manual(referenceTR))
	base, _ := penSettingFor("COM12")
	if err := base.forFace("lower").save(6); err != nil {
		t.Fatal(err)
	}
	if err := d.panel.s.liftSetting.save(1.5); err != nil {
		t.Fatal(err)
	}
	if s := settle(t, d, d.Park(sheet.Clip{Edge: "left", Depth: 23})); s.Phase != "error" || len(port.moves) > 0 {
		t.Fatal("wrong-direction Z caused motion", s, port.moves)
	}
}

func TestPauseAtLiftAndResumeOrStop(t *testing.T) {
	for _, stop := range []bool{false, true} {
		d := NewService(nil)
		bindSim(t, d)
		job := strings.Replace(referenceJob, "[[[45,50],[46,55]]]", "[[[45,50],[46,55]],[[50,56],[55,60]],[[55,60],[65,65]]]", 1)
		d.wire.Lock()
		err := d.PrintPage(job, "fast")
		run := d.Status().Run
		if err != nil || d.SetPaused(run, true) != nil || d.SetPaused(run-1, false) == nil {
			d.wire.Unlock()
			t.Fatal("pause", err)
		}
		d.wire.Unlock()
		until := time.Now().Add(4 * time.Second)
		for !d.Status().Paused && time.Now().Before(until) {
			time.Sleep(time.Millisecond)
		}
		st := d.Status()
		if !st.Paused || !st.Busy || st.Down || st.AcceptedMoves <= 0 || st.AcceptedMoves >= st.TotalMoves || st.Sent != 1 || st.X != 46 || st.Y != 55 || st.Returning || st.PausePending {
			t.Fatal(st)
		}
		if stop {
			d.StopMotion()
		} else if err := d.SetPaused(run, false); err != nil {
			t.Fatal(err)
		}
		final := settle(t, d, nil)
		if final.Paused || final.Busy || final.Reminder || final.Run != run {
			t.Fatal(final)
		}
		if stop {
			if final.Phase != "stopped" {
				t.Fatal(final)
			}
		} else if final.Phase != "print" || final.Sent != 3 || final.AcceptedMoves != final.TotalMoves || final.TotalMoves != st.TotalMoves || final.Down || final.X != 200 || final.Y != 30 {
			t.Fatal(final)
		}
		d.Close()
	}
}

func TestSingleContourHasProgressBeforeItsLift(t *testing.T) {
	d := NewService(nil)
	bindSim(t, d)
	defer d.Close()
	job := strings.Replace(referenceJob, "[46,55]", strings.Repeat("[46,55],[47,56],", 30)+"[46,55]", 1)
	if err := d.PrintPage(job, "fast"); err != nil {
		t.Fatal(err)
	}
	until := time.Now().Add(4 * time.Second)
	for time.Now().Before(until) {
		s := d.Status()
		if s.AcceptedMoves > 0 && s.AcceptedMoves < s.TotalMoves && s.Busy && s.Sent == 0 && s.Strokes == 1 {
			last := settle(t, d, nil)
			if last.Sent != 1 || last.AcceptedMoves != last.TotalMoves || last.Phase != "print" {
				t.Fatal(last)
			}
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatal(d.Status())
}

type shortPort struct {
	*simulatedPort
	skipQueries int
	truncate    bool
	writes      int
}

func (p *shortPort) Write(b []byte) (int, error) {
	if string(b) == "?" && p.skipQueries > 0 {
		p.skipQueries--
		return 0, nil
	}
	if p.truncate && strings.HasPrefix(string(b), "G1 ") {
		p.writes++
		return 2, nil
	}
	return p.simulatedPort.Write(b)
}

func TestTransientStatusWriteAndTruncatedMotion(t *testing.T) {
	port := &shortPort{simulatedPort: newSimulator()}
	d := &Service{open: func(string) (io.ReadWriteCloser, error) { return port, nil }}
	bindSim(t, d)
	defer d.Close()
	port.skipQueries = 1
	if s := settle(t, d, d.PrintPage(referenceJob, "fast")); s.Phase != "print" || s.Sent != 1 {
		t.Fatal(s)
	}
	port.truncate = true
	s := settle(t, d, d.PrintPage(referenceJob, "fast"))
	if s.Phase != "error" || s.Bound || s.Reminder || s.Port != "" || port.writes != 1 || !strings.Contains(s.Message, "порт принял 2 из") {
		t.Fatal(s, port.writes)
	}
}
