package main

import (
	"bytes"
	"context"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"
)

// This port applies only the three-axis absolute G1 subset used by sheet mode.
type sheetController struct {
	reply    bytes.Buffer
	pos      position
	pins     string
	build    string
	fault    string
	writes   []string
	moves    []position
	planner  bool
	queued   int
	barrier  bool
	draining int
	settings string
}

func (c *sheetController) Read(p []byte) (int, error) {
	if c.reply.Len() == 0 {
		time.Sleep(time.Millisecond)
		return 0, nil
	}
	return c.reply.Read(p)
}
func (c *sheetController) Write(p []byte) (int, error) {
	line := strings.TrimSpace(string(p))
	c.writes = append(c.writes, line)
	switch {
	case line == "?":
		if c.fault != "" && len(c.moves) > 0 {
			fmt.Fprintln(&c.reply, c.fault)
			break
		}
		state := "Idle"
		if c.planner && len(c.moves) > 0 && !c.barrier {
			state = "Run"
		}
		if c.barrier && c.draining > 0 {
			c.draining--
			state = "Run"
		}
		fmt.Fprintf(&c.reply, "<%s|WPos:%.3f,%.3f,%.3f%s>\n", state, c.pos[0], c.pos[1], c.pos[2], c.pins)
		for c.queued > 0 {
			fmt.Fprintln(&c.reply, "ok")
			c.queued--
		}
	case line == "$I":
		fmt.Fprintf(&c.reply, "[VER:%s]\nok\n", c.build)
	case line == "$$":
		fmt.Fprint(&c.reply, "$3=7\n$5=1\n$13=0\n$20=0\n$21=0\n$22=0\n$100=80\n$101=80\n")
		if c.settings == "" {
			fmt.Fprintln(&c.reply, "$102=100")
		} else {
			fmt.Fprint(&c.reply, c.settings)
		}
		fmt.Fprintln(&c.reply, "ok")
	case strings.HasPrefix(line, "G21 G90 G94 G1 "), strings.HasPrefix(line, "G1 "):
		for _, v := range strings.Fields(line) {
			if axis := strings.IndexByte("XYZ", v[0]); axis >= 0 {
				n, err := strconv.ParseFloat(v[1:], 64)
				if err != nil {
					return 0, err
				}
				c.pos[axis] = n
			}
		}
		c.moves = append(c.moves, c.pos)
		if c.planner {
			c.queued++
			break
		}
		fmt.Fprintln(&c.reply, "ok")
	case line == "G4 P0":
		c.barrier = true
		fmt.Fprintln(&c.reply, "ok")
	case line == "!":
	default:
		return 0, fmt.Errorf("unexpected command %q", line)
	}
	return len(p), nil
}

func TestSegmentedStrokeUsesPlannerThroughRaisedReturn(t *testing.T) {
	origin := sheetOrigin{grid: gridPoint{100, 150}, work: position{74, -79, 0}}
	points := make([]gridPoint, 25)
	for i := range points {
		points[i] = gridPoint{100 + float64(i+1)*.5, 150}
	}
	points[len(points)-1] = origin.grid // closed stroke also requires a drain
	for _, fault := range []string{"", "<Run|WPos:74,-79,5|Pn:X>", "<Run|WPos:74,-79,1|Pn:XY>", "ALARM:1"} {
		c := &sheetController{build: "1.3a.20221114:", pos: position{74, -79, 5}, pins: "|Pn:XY", fault: fault, planner: true, draining: 2}
		s, err := bindSheet(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		path := sheetPath{last: s.current}
		for _, point := range points {
			path.move(origin.target(point, 5), 600)
		}
		err = s.stream(path, nil)
		if fault != "" {
			if err == nil || len(c.moves) >= len(points) || c.writes[len(c.writes)-1] != "!" || c.barrier {
				t.Fatal(fault, c.writes, err)
			}
			continue
		}
		if err != nil || !c.barrier || len(c.moves) != len(points) || s.current != (position{74, -79, 5}) {
			t.Fatal(c.moves, err)
		}
		wire := strings.Join(c.writes, "\n")
		if !strings.Contains(wire, " F600\nG1") || strings.Count(wire, "G4 P0") != 1 || !strings.HasSuffix(wire, "?") {
			t.Fatal(wire)
		}
	}
}

func TestSheetSession(t *testing.T) {
	origin := position{-3, 50, 7}
	job := sheetFile{Clip: sheetClip{"left", 14}, Strokes: [][]gridPoint{{{101, 150}, {103, 152}}, {{106, 152}, {107, 151}}}}
	for _, pins := range []string{"", "|Pn:XY"} {
		c := &sheetController{pos: origin, pins: pins, build: "1.3a.20221114:"}
		s, err := bindSheet(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		var out bytes.Buffer
		// Refuse writing before touch calibration, rehearse, test signed Z, write, return.
		if err = sheetConsole(s, &job, strings.NewReader("100,150\n3\n2\n1\n-1\n1\n3\n0\n"), &out); err != nil {
			t.Fatal(err)
		}
		want := []position{{-2, 50, 7}, {0, 52, 7}, {3, 52, 7}, {4, 51, 7}, origin,
			{-3, 50, 6}, origin,
			{-2, 50, 7}, {-2, 50, 6}, {0, 52, 6}, {0, 52, 7}, {3, 52, 7}, {3, 52, 6}, {4, 51, 6}, {4, 51, 7}, origin}
		if !strings.Contains(out.String(), "Сначала проверьте касание") || !reflect.DeepEqual(c.moves, want) {
			t.Fatalf("moves %v\n%s", c.moves, out.String())
		}
	}
}

func TestSheetConsoleSpeeds(t *testing.T) {
	for _, tc := range []struct {
		input string
		want  [3]int
	}{
		{"5000,4900,1200", [3]int{5000, 4900, 1200}},
		{"3000,1800", [3]int{3000, 1800, penFeed}},
		{"3000,1800,8001", [3]int{5000, 5000, 8000}},
		{"3000,1800,1.5", [3]int{5000, 5000, 8000}},
		{"3000,5001,1200", [3]int{5000, 5000, 8000}},
	} {
		c := &sheetController{build: "1.3a.20221114:"}
		s, err := bindSheet(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		job := sheetFile{Clip: sheetClip{"left", 23}}
		input := strings.NewReader("N\nM\n6\n" + tc.input + "\n0\n")
		if err := sheetConsole(s, &job, input, &bytes.Buffer{}); err != nil {
			t.Fatal(err)
		}
		if got := [3]int{s.travelFeed, s.writeFeed, s.zFeed}; got != tc.want || len(c.moves) != 0 {
			t.Errorf("input %q: speeds %v, want %v, moves %v", tc.input, got, tc.want, c.moves)
		}
	}
}

func TestTransportLiftBeforeLongXYAndAnyReturn(t *testing.T) {
	for _, down := range []float64{2, -2} {
		c := &sheetController{build: "1.3a.20221114:"}
		s, err := bindSheet(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		s.lift = -math.Copysign(1, down)
		s.writeFeed, s.travelFeed, s.zFeed = 5000, 5000, 8000
		o := sheetOrigin{grid: gridPoint{30, 24}}
		j := sheetFile{Clip: sheetClip{"left", 23}, Strokes: [][]gridPoint{{{60, 24}, {61, 24}}, {{62, 24}, {31, 24}}}}
		if err = s.follow(&j, o, down, nil); err != nil {
			t.Fatal(err)
		}
		high := s.lift
		want := []position{{0, 0, high}, {30, 0, high}, {30, 0, 0}, {30, 0, down}, {31, 0, down}, {31, 0, 0},
			{32, 0, 0}, {32, 0, down}, {1, 0, down}, {1, 0, 0}, {1, 0, high}, {0, 0, high}, {}}
		if !reflect.DeepEqual(c.moves, want) {
			t.Fatalf("got %v, want %v", c.moves, want)
		}
		c.moves = nil
		if err = s.follow(&j, o, 0, nil); err != nil {
			t.Fatal(err)
		}
		for _, p := range c.moves[:len(c.moves)-1] {
			if p[2] != high {
				t.Fatalf("dry run descended: %v", c.moves)
			}
		}
	}
}

func TestRegripAndRejectedLift(t *testing.T) {
	for _, answer := range []string{"1\n0\n", "!\n", ""} {
		c := &sheetController{build: "1.3a.20221114:"}
		s, err := bindSheet(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		s.penSetting = penSetting(filepath.Join(t.TempDir(), "down"))
		s.liftSetting = penSetting(filepath.Join(t.TempDir(), "lift"))
		if err = s.penSetting.save(4.6); err != nil {
			t.Fatal(err)
		}
		if err = s.liftSetting.save(-1.2); err != nil {
			t.Fatal(err)
		}
		err = sheetConsole(s, &sheetFile{Clip: sheetClip{"left", 23}}, strings.NewReader("T\nB\n1.5\nH\n1\n"+answer), &bytes.Buffer{})
		lift, want := 0., []position{{0, 0, 1.5}, {0, 0, .5}}
		if answer == "1\n0\n" {
			lift = -1
			want = append(want, position{0, 0, 1.5})
		}
		if (err == nil) != (lift != 0) || !reflect.DeepEqual(c.moves, want) {
			t.Fatal(err, c.moves, want)
		}
		d, _ := s.penSetting.load()
		u, _ := s.liftSetting.load()
		if d != 0 || u != lift {
			t.Fatal(d, u)
		}
	}
}

func TestTouchWithSavedBtWriterTravel(t *testing.T) {
	c := &sheetController{build: "1.3a.20221114:", pins: "|Pn:XY"}
	s, err := bindSheet(context.Background(), c)
	if err != nil {
		t.Fatal(err)
	}
	job := sheetFile{Clip: sheetClip{"left", 14}}
	var out bytes.Buffer
	if err = sheetConsole(s, &job, strings.NewReader("100,150\n1\n10.1\n1\n5.2\n\n0\n"), &out); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(c.moves, []position{{0, 0, 5.2}, {0, 0, 0}}) {
		t.Fatal(c.moves)
	}
}

func TestNotebookWord(t *testing.T) {
	job, err := loadSheet(filepath.Join("testdata", "mai-y70.plottery.json"))
	if err != nil {
		t.Fatal(err)
	}
	origin := sheetOrigin{grid: gridPoint{30, 30}, work: position{-108.296, -71.398, 0}}
	for _, depth := range []float64{0, 4.6, -2} {
		c := &sheetController{pos: origin.work, build: "1.3a.20221114:"}
		s, err := bindSheet(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		if err = s.follow(job, origin, depth, nil); err != nil {
			t.Fatal(err)
		}
		want := []position{}
		for _, line := range job.Strokes {
			want = append(want, origin.target(line[0], 0))
			if depth != 0 {
				want = append(want, origin.target(line[0], depth))
			}
			for _, p := range line[1:] {
				want = append(want, origin.target(p, depth))
			}
			if depth != 0 {
				want = append(want, origin.target(line[len(line)-1], 0))
			}
		}
		want = append(want, origin.work)
		if len(want) != len(c.moves) || strings.Count(strings.Join(c.writes, "\n"), "G4 P0") != 1 {
			t.Fatalf("depth %g: %d moves, expected %d and one final barrier", depth, len(c.moves), len(want))
		}
		for i, target := range want {
			for axis := range target {
				if math.Abs(target[axis]-c.moves[i][axis]) > .00051 {
					t.Fatalf("depth %g, move %d: %v, want %v", depth, i, c.moves[i], target)
				}
			}
		}
	}
}

// Deliver one reply per read to exercise partial replenishment of the RX
// window. The real controller can acknowledge while further blocks are in flight.
type measuredRX struct {
	*sheetController
	pending       []int
	used          int
	replies       int
	refilled      bool
	staleAtReturn bool
	polls         int
}

func (p *measuredRX) Write(data []byte) (int, error) {
	if data[0] == 'G' {
		if p.replies > 0 && p.used > 0 {
			p.refilled = true
		}
		p.pending = append(p.pending, len(data))
		p.used += len(data)
		if p.used > 96 {
			return 0, fmt.Errorf("RX window exceeded: %d bytes", p.used)
		}
	}
	if string(data) == "?" && p.staleAtReturn {
		p.polls++
		if p.polls == 1 {
			fmt.Fprintln(&p.reply, "<Idle|WPos:0,0,0>")
		} else {
			fmt.Fprintln(&p.reply, "ALARM:1")
		}
		return len(data), nil
	}
	return p.sheetController.Write(data)
}

func (p *measuredRX) Read(data []byte) (int, error) {
	line, err := p.reply.ReadString('\n')
	if line == "ok\n" {
		p.used -= p.pending[0]
		p.pending = p.pending[1:]
		p.replies++
	}
	return copy(data, line), err
}

func TestRefillOnAckAndRequireFreshFinalStatus(t *testing.T) {
	for _, stale := range []bool{false, true} {
		p := &measuredRX{sheetController: &sheetController{}, staleAtReturn: stale}
		s := &sheetSession{trialSession: &trialSession{port: p, reader: lineReader{port: p}, ctx: context.Background()}}
		path := sheetPath{last: s.current}
		path.move(position{0, 0, 2}, penFeed)
		if !stale {
			for i := 1; i <= 100; i++ {
				path.move(position{float64(i), 0, 2}, 1800)
			}
			path.move(position{100, 0, 0}, penFeed)
		}
		path.move(position{}, penFeed)
		err := s.stream(path, nil)
		if stale {
			if err == nil || p.polls != 2 || p.writes[len(p.writes)-1] != "!" {
				t.Fatal("accepted status requested before final barrier", err, p.polls, p.writes)
			}
		} else if err != nil || !p.refilled || p.used != 0 {
			t.Fatal("RX accounting or streaming failed", err, p.refilled, p.used)
		}
	}
}

func TestSheetRejectsChangedZSteps(t *testing.T) {
	for _, setting := range []string{"$102=80\n", "$103=100\n"} {
		c := &sheetController{build: "1.3a.20221114:", settings: setting}
		if _, err := bindSheet(context.Background(), c); err == nil || len(c.moves) > 0 {
			t.Fatal("unverified Z scale", setting, err)
		}
	}
}

func TestStatusMustLieOnAnAlreadySentSegment(t *testing.T) {
	start := position{1, 1, 0}
	sent := []sheetBlock{{target: position{1, 1, 4.5}}, {target: position{8, 8, 4.5}}, {target: position{8, 8, 0}}}
	for _, sample := range []struct {
		pos         position
		sent, first int
		valid       bool
	}{
		{position{4, 4.03, 4.49}, 2, 0, true},
		{position{4, 6, 4.5}, 2, 0, false}, // inside rectangle but off the writing line
		{position{4, 4, 3}, 3, 0, false},   // Z changed while writing
		{position{8, 8, 2}, 2, 0, false},   // lift has not been sent yet
		{position{8, 8, 2}, 3, 0, true},
		{position{1, 1, 2}, 3, 2, false}, // earlier touchdown already passed
	} {
		st := motionStatus{state: "Run", frame: "WPos", pos: sample.pos}
		_, err := checkSheetStatus(st, start, sent[:sample.sent], sample.first)
		if (err == nil) != sample.valid {
			t.Fatal(sample, err)
		}
	}
}

func TestCalibrationLine(t *testing.T) {
	origin := position{74, -79, 1}
	path := []position{{74, -79, 3}, {84, -79, 3}, {84, -79, 1}, origin}
	for _, test := range []struct {
		name, input, message string
		moves                []position
	}{
		{"confirmed", "30,30\n4\n2\n1\n0\n", "3 — написать лист", path},
		{"missed", "30,30\n4\n2\n\n3\n0\n", "Сначала проверьте касание", path},
		{"cancelled", "30,30\n4\n\n0\n", "Enter — отмена", nil},
		{"clamp", "188,30\n4\n0\n", "требуется 10 мм", nil},
	} {
		t.Run(test.name, func(t *testing.T) {
			c := &sheetController{pos: origin, build: "1.3a.20221114:"}
			s, err := bindSheet(context.Background(), c)
			if err != nil {
				t.Fatal(err)
			}
			var out bytes.Buffer
			job := sheetFile{Clip: sheetClip{"right", 14}}
			if err = sheetConsole(s, &job, strings.NewReader(test.input), &out); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(c.moves, test.moves) || !strings.Contains(out.String(), test.message) {
				t.Fatalf("moves %v\n%s", c.moves, out.String())
			}
		})
	}
}

func TestSheetSpeeds(t *testing.T) {
	for _, tc := range []struct {
		name, menu    string
		travel, write int
	}{
		{"defaults", "", 3000, 1800},
		{"custom", "6\n2400,900\n", 2400, 900},
		{"invalid keeps both", "6\n2400,900\n6\n1600,5001\n6\n900.5,600\n6\nwrong\n", 2400, 900},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := &sheetController{build: "1.3a.20221114:"}
			s, err := bindSheet(context.Background(), c)
			if err != nil {
				t.Fatal(err)
			}
			job := sheetFile{Clip: sheetClip{"left", 14}, Strokes: [][]gridPoint{{{101, 150}, {102, 150}, {103, 150}}}}
			input := "100,150\n" + tc.menu + "2\n1\n2\n1\n3\n0\n"
			var out bytes.Buffer
			if err = sheetConsole(s, &job, strings.NewReader(input), &out); err != nil {
				t.Fatal(err)
			}
			var feeds []int
			var active int
			for _, line := range c.writes {
				if strings.Contains(line, "G1 ") {
					if _, tail, ok := strings.Cut(line, " F"); ok {
						v, err := strconv.Atoi(tail)
						if err != nil {
							t.Fatal(line, err)
						}
						active = v
					}
					feeds = append(feeds, active)
				}
			}
			travel, write := tc.travel, tc.write
			want := []int{
				travel, travel, travel, travel, // raised rehearsal
				200, 200, // touch test
				travel, 600, write, write, 600, travel, // write and return
			}
			if !reflect.DeepEqual(feeds, want) {
				t.Fatalf("feeds %v, want %v", feeds, want)
			}
		})
	}
}

func TestReusePenDepthAcrossConnections(t *testing.T) {
	setting := penSetting(filepath.Join(t.TempDir(), "plotter", "pen.depth-mm"))
	job := sheetFile{Clip: sheetClip{"left", 14}, Strokes: [][]gridPoint{{{30, 30}, {40, 30}}}}
	run := func(menu string) []position {
		t.Helper()
		c := &sheetController{build: "1.3a.20221114:", pos: position{2, 3, 1}}
		s, err := bindSheet(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		s.penSetting = setting
		var out bytes.Buffer
		if err = sheetConsole(s, &job, strings.NewReader("30,30\n"+menu+"0\n"), &out); err != nil {
			t.Fatal(err)
		}
		return c.moves
	}
	if moves := run("7\n4.5\n7\n3,5\n"); len(moves) != 0 {
		t.Fatal(moves)
	}
	want := []position{{2, 3, 4.5}, {12, 3, 4.5}, {12, 3, 1}, {2, 3, 1}}
	if moves := run("7\nNaN\n7\n\n3\n"); !reflect.DeepEqual(moves, want) {
		t.Fatal(moves)
	}
	run("1\n2\n\n")
	if moves := run("3\n"); len(moves) != 0 {
		t.Fatal("unconfirmed probe restored old depth", moves)
	}
	run("4\n3.5\n1\n")
	if d, err := setting.load(); err != nil || d != 3.5 {
		t.Fatal(d, err)
	}
	if moves := run("7\n0\n3\n"); len(moves) != 0 {
		t.Fatal(moves)
	}
}

func TestApproachFirstStrokeThenCalibrate(t *testing.T) {
	c := &sheetController{pos: position{74, -79, 1}, build: "1.3a.20221114:"}
	s, err := bindSheet(context.Background(), c)
	if err != nil {
		t.Fatal(err)
	}
	job := sheetFile{Clip: sheetClip{"left", 14}, Strokes: [][]gridPoint{{{30, 30}, {31, 30}}}}
	var out bytes.Buffer
	if err = sheetConsole(s, &job, strings.NewReader("40,40\n5\n5\n4\n2\n1\n3\n0\n"), &out); err != nil {
		t.Fatal(err)
	}
	start := position{64, -89, 1}
	want := []position{
		start, {64, -89, 3}, {74, -89, 3}, {74, -89, 1}, start,
		{64, -89, 3}, {65, -89, 3}, {65, -89, 1}, start,
	}
	if !reflect.DeepEqual(c.moves, want) {
		t.Fatalf("moves %v\n%s", c.moves, out.String())
	}
}

func TestUpperRightStopIsAnEntryOnly(t *testing.T) {
	work := position{74.704, -79.398, 0}
	start := position{-108.296, -71.398, 0}
	for _, tc := range []struct {
		label, input, edge string
		depth, lastY       float64
		reject             bool
		moves              []position
	}{
		{"bind only", "R\n1\n2\n3\n4\n0\n", "left", 14, 30, false, nil},
		{"enter once", "213,22\n5\n5\n0\n", "left", 14, 30, false, []position{start}},
		{"right clip", "R\n5\n", "right", 14, 30, true, nil},
		{"top clip", "R\n5\n", "top", 25, 30, true, nil},
		{"later stroke too high", "R\n5\n", "left", 14, 10, true, nil},
		{"at upper limit", "R\n5\n", "left", 14, 22, true, nil},
		{"other outside point", "215,22\n5\n", "left", 14, 30, true, nil},
	} {
		t.Run(tc.label, func(t *testing.T) {
			c := &sheetController{pos: work, build: "1.3a.20221114:", pins: "|Pn:XY"}
			s, err := bindSheet(context.Background(), c)
			if err != nil {
				t.Fatal(err)
			}
			job := sheetFile{Clip: sheetClip{tc.edge, tc.depth}, Strokes: [][]gridPoint{{{30, 30}, {40, tc.lastY}}}}
			var out bytes.Buffer
			err = sheetConsole(s, &job, strings.NewReader(tc.input), &out)
			if (err != nil) != tc.reject || !reflect.DeepEqual(c.moves, tc.moves) {
				t.Fatalf("moves %v, error %v\n%s", c.moves, err, out.String())
			}
		})
	}
}

func TestSheetStopsOnChangedController(t *testing.T) {
	for _, fault := range []string{"<Idle|WPos:1,0,0|Pn:X>", "<Alarm|WPos:1,0,0|Pn:XY>", "Grbl 1.3a", "<Idle|MPos:1,0,0|Pn:XY>", "<Run|WPos:25,0,0|Pn:XY>"} {
		c := &sheetController{build: "1.3a.20221114:", pins: "|Pn:XY", fault: fault}
		s, err := bindSheet(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		err = s.move(position{1, 0, 0}, 600)
		if err == nil || len(c.moves) != 1 || c.writes[len(c.writes)-1] != "!" {
			t.Fatal(fault, c.writes, err)
		}
	}
	c := &sheetController{build: "other", pins: "|Pn:XY"}
	if _, err := bindSheet(context.Background(), c); err == nil || len(c.moves) != 0 {
		t.Fatal("unknown build accepted")
	}
}

func TestLoadSheetBeforeOpeningPort(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sheet.json")
	base := `{"version":1,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"none","depth":24},"strokes":[[[25,23]]]} `
	for _, test := range []struct {
		from, to string
		valid    bool
	}{
		{"25,23", "25,22", false}, {"25,23", "25,22.1", true}, {"25,23", "25,19.999", false}, {"25,23", "8,23", false}, {"25,23", "9,23", true}, {"25,23", "30", false}, {"25,23", "30,null", false}, {"25,23", "25,23,11", false},
		{"25,23", "25,300", false}, {"25,23", "8.05,23", false}, {"none", "right", true}, {"none", "top", false},
		{"BtWriter", "Other", false}, {"grid-mm-right-down", "corner", false}, {"} ", "} {}", false},
	} {
		if err := os.WriteFile(path, []byte(strings.Replace(base, test.from, test.to, 1)), 0600); err != nil {
			t.Fatal(err)
		}
		_, err := loadSheet(path)
		if (err == nil) != test.valid {
			t.Fatal(test, err)
		}
	}
}

func TestMeasuredPageLimits(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notebook.json")
	for _, tc := range []struct {
		paper, point string
		valid        bool
	}{
		{"[[30,-1.5],[178,208.5]]", "[35,200]", true},
		{"[[30,0],[178,208.5]]", "[35,209]", false}, // inside the bed, beyond the paper
		{"[[30,0],[178,208.5]]", "[29,80]", false},
		{"[[30,0],[178,208.5]]", "[177.95,80]", false},
		{"null", "[35,80]", false},
		{"[]", "[35,80]", false},
		{"[[30,0],[25,200]]", "[35,80]", false},
	} {
		data := fmt.Sprintf(`{"version":2,"space":"grid-mm-right-down","device":"BtWriter","clip":{"edge":"left","depth":23},"paper":%s,"strokes":[[%s]]}`, tc.paper, tc.point)
		if err := os.WriteFile(path, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := loadSheet(path); (err == nil) != tc.valid {
			t.Fatal(tc, err)
		}
	}
}

func TestNotebookParkAndRaisedFrame(t *testing.T) {
	job := sheetFile{Version: 2, Paper: []gridPoint{{30, 0}, {178, 208.5}}, Clip: sheetClip{"left", 23}, Strokes: [][]gridPoint{{{40, 75}, {60, 80}}, {{50, 100}, {55, 90}}}}
	for _, input := range []string{"N\n1\n4\n9\n0\n", "R\n8\n9\n0\n"} {
		c := &sheetController{build: "1.3a.20221114:", pos: position{5, 8, 1}}
		s, err := bindSheet(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		var out bytes.Buffer
		if err = sheetConsole(s, &job, strings.NewReader(input), &out); err != nil {
			t.Fatal(err)
		}
		park := position{5, 8, 1}
		var want []position
		if input[0] == 'R' {
			park = position{-178, 16, 1}
			want = append(want, park)
		}
		origin := sheetOrigin{grid: notebookPark, work: park}
		for _, p := range []gridPoint{{40, 75}, {60, 75}, {60, 100}, {40, 100}, {40, 75}, notebookPark} {
			want = append(want, origin.target(p, 0))
		}
		if !reflect.DeepEqual(c.moves, want) {
			t.Fatal(c.moves, want)
		}
	}
}

func TestPageQueueWaitsForPaperAndLoadsEachContactDepth(t *testing.T) {
	for _, tc := range []struct {
		name, input, fault string
		depths             []float64
		completed          bool
	}{
		{"three pages", "3\n-\n3\n3\n", "", []float64{3.6, 7.7, 3.6}, true},
		{"leave after first page", "3\n0\n", "", []float64{3.6}, false},
		{"rehearsal", "2\n0\n", "", nil, false},
		{"interrupted first page", "3\n3\n", "ALARM:1", nil, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := &sheetController{build: "1.3a.20221114:", fault: tc.fault, planner: true, draining: 1}
			s, err := bindSheet(context.Background(), c)
			if err != nil {
				t.Fatal(err)
			}
			base := penSetting(filepath.Join(t.TempDir(), "depth"))
			s.penSetting, s.liftSetting = base, penSetting(filepath.Join(t.TempDir(), "lift"))
			for p, d := range map[penSetting]float64{base.forFace("lower"): 3.6, base.forFace("upper"): 8, s.liftSetting: -1.5} {
				if err = p.save(d); err != nil {
					t.Fatal(err)
				}
			}
			lower := sheetFile{Face: "lower", Home: &notebookPark, Clip: sheetClip{"left", 23}, Paper: []gridPoint{{10, 142.5}, {218.5, 303.5}}, Strokes: [][]gridPoint{{{45, 160}, {55, 160}}}}
			upper := sheetFile{Face: "upper", Home: &notebookPark, Clip: lower.Clip, Paper: []gridPoint{{10, -18}, {218.5, 142.5}}, Strokes: [][]gridPoint{{{45, 80}, {55, 80}}}}
			var out bytes.Buffer
			err = sheetConsole(s, &lower, strings.NewReader("N\n"+tc.input), &out, &upper, &lower)
			log := out.String()
			if tc.fault != "" {
				if err == nil || strings.Contains(log, "Следующая страница") || strings.Contains(log, "Очередь завершена") {
					t.Fatal(err, log)
				}
				return
			}
			var depths []float64
			for _, m := range c.moves {
				if m[0] == 25 && m[2] > 0 {
					depths = append(depths, m[2])
				}
			}
			if err != nil || !reflect.DeepEqual(depths, tc.depths) || c.pos != (position{}) ||
				strings.Contains(log, "Очередь завершена") != tc.completed ||
				strings.Contains(log, "Оставьте разворот") != (len(depths) > 0) ||
				strings.Contains(log, "Перелистните один лист") != tc.completed {
				t.Fatal(err, depths, c.pos, log)
			}
		})
	}
}

func TestFineDepthIsSignedAndDoesNotMove(t *testing.T) {
	c := &sheetController{build: "1.3a.20221114:"}
	s, err := bindSheet(context.Background(), c)
	if err != nil {
		t.Fatal(err)
	}
	base := penSetting(filepath.Join(t.TempDir(), "depth"))
	s.penSetting = base
	if err := base.forFace("upper").save(-2); err != nil {
		t.Fatal(err)
	}
	job := sheetFile{Face: "upper", Clip: sheetClip{"left", 23}}
	err = sheetConsole(s, &job, strings.NewReader("N\n-\n0\n"), &bytes.Buffer{})
	d, readErr := base.forFace("upper").load()
	if err != nil || readErr != nil || d != -1.7 || len(c.moves) != 0 {
		t.Fatal(err, readErr, d, c.moves)
	}
}

func TestNextPageNeedsItsOwnCalibration(t *testing.T) {
	c := &sheetController{build: "1.3a.20221114:"}
	s, err := bindSheet(context.Background(), c)
	if err != nil {
		t.Fatal(err)
	}
	s.penSetting = penSetting(filepath.Join(t.TempDir(), "depth"))
	s.liftSetting = penSetting(filepath.Join(t.TempDir(), "lift"))
	if err := s.penSetting.forFace("upper").save(7.7); err != nil {
		t.Fatal(err)
	}
	if err := s.liftSetting.save(-1.5); err != nil {
		t.Fatal(err)
	}
	upper := sheetFile{Face: "upper", Clip: sheetClip{"left", 23}, Paper: []gridPoint{{10, -18}, {218.5, 142.5}}, Strokes: [][]gridPoint{{{55, 80}, {65, 80}}}}
	lower := sheetFile{Face: "lower", Clip: upper.Clip, Paper: []gridPoint{{10, 142.5}, {218.5, 303.5}}, Strokes: [][]gridPoint{{{55, 160}, {65, 160}}}}
	var out bytes.Buffer
	err = sheetConsole(s, &upper, strings.NewReader("N\n3\n3\n0\n"), &out, &lower)
	if err != nil || strings.Count(out.String(), "Лист пройден") != 1 || !strings.Contains(out.String(), "Сначала проверьте касание") || !strings.Contains(out.String(), "Перелистните один лист") {
		t.Fatal(err, out.String())
	}
	lower.Paper[0].Y += 10
	if text := pageChangeInstruction(&upper, &lower); strings.Contains(text, "Перелистните") || !strings.Contains(text, "по меткам") {
		t.Fatal(text)
	}
}

func TestLoadNextPageStaysAtParkUntilSelected(t *testing.T) {
	path := filepath.Join(t.TempDir(), "next page.plottery.json")
	data := `{"version":2,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"left","depth":23},"paper":[[30,0],[178,208.5]],"strokes":[[[80,145],[100,145]]]}`
	if err := os.WriteFile(path, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
	old := sheetFile{Clip: sheetClip{"left", 23}, Strokes: [][]gridPoint{{{41, 74}, {43, 80}}}}
	for _, draw := range []bool{false, true} {
		c := &sheetController{build: "1.3a.20221114:"}
		s, err := bindSheet(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		input := "N\nL\n" + path + ".missing\nl\n\"" + path + "\"\n"
		if draw {
			input += "2\n"
		}
		var out bytes.Buffer
		if err = sheetConsole(s, &old, strings.NewReader(input+"0\n"), &out); err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(out.String(), "Остаётся прежнее задание") || !strings.Contains(out.String(), "Открыт лист") {
			t.Fatal(out.String())
		}
		var want []position
		if draw {
			want = []position{{50, 115, 0}, {70, 115, 0}, {0, 0, 0}}
		}
		if !reflect.DeepEqual(c.moves, want) {
			t.Fatal(c.moves, want)
		}
	}
}

func TestManualPanelRaisesBeforeXYAndParksAtBoundHeight(t *testing.T) {
	c := &sheetController{build: "1.3a.20221114:", pos: position{12, 24, 7}}
	s, err := bindSheet(context.Background(), c)
	if err != nil {
		t.Fatal(err)
	}
	p := manualPanel{s: s}
	x, y := 210., 22.
	req := manualRequest{Action: "bind", X: &x, Y: &y, Clip: sheetClip{"left", 23}, Paper: []gridPoint{{10, -18}, {218.5, 142.5}}}
	if err = p.action(req); err != nil {
		t.Fatal(err)
	}
	if err = p.action(manualRequest{Action: "down", Depth: 3}); err == nil {
		t.Fatal("touch at outside stop")
	}
	x, y = 85, 120
	req.Action = "move"
	if err = p.action(req); err != nil {
		t.Fatal(err)
	}
	if err = p.action(manualRequest{Action: "down", Depth: 3}); err != nil {
		t.Fatal(err)
	}
	x, y = 84, 120
	req.Action = "correct"
	if err = p.action(req); err == nil {
		t.Fatal("rebind while touching")
	}
	before := len(c.moves)
	if err = p.action(manualRequest{Action: "park"}); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(c.moves[before:], []position{{-113, 122, 7}, {-168, 32, 7}}) {
		t.Fatal(c.moves)
	}
	if p.at != notebookPark || p.down {
		t.Fatal(p)
	}
	x, y = 31, 30
	if err = p.action(req); err != nil {
		t.Fatal(err)
	}
	if len(c.moves) != before+2 || p.at.X != 31 {
		t.Fatal("correction moved carriage")
	}
	x, y = 40, 19
	req.Action = "move"
	if err = p.action(req); err == nil {
		t.Fatal("blind zone allowed")
	}
}

func TestSpreadHomeAndSeparateContactDepths(t *testing.T) {
	base := penSetting(filepath.Join(t.TempDir(), "depth"))
	if err := base.forFace("upper").save(2); err != nil {
		t.Fatal(err)
	}
	if err := base.forFace("lower").save(3); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "lower.json")
	if err := os.WriteFile(path, []byte(`{"version":2,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"left","depth":23},"home":[30,30],"face":"lower","paper":[[10,142.5],[218.5,300]],"strokes":[[[40,190],[41,190]]]}`), 0600); err != nil {
		t.Fatal(err)
	}
	c := &sheetController{build: "1.3a.20221114:"}
	s, err := bindSheet(context.Background(), c)
	if err != nil {
		t.Fatal(err)
	}
	s.penSetting = base
	s.liftSetting = penSetting(filepath.Join(t.TempDir(), "high"))
	if err = s.liftSetting.save(-1); err != nil {
		t.Fatal(err)
	}
	old := sheetFile{Version: 2, Home: &notebookPark, Face: "upper", Clip: sheetClip{"left", 23}, Paper: []gridPoint{{10, -18}, {218.5, 142.5}}, Strokes: [][]gridPoint{{{50, 80}, {52, 80}}}}
	if err = sheetConsole(s, &old, strings.NewReader("85,120\n3\nL\n"+path+"\n3\n0\n"), &bytes.Buffer{}); err != nil {
		t.Fatal(err)
	}
	park := position{-55, -90, 0}
	if c.moves[0] != (position{0, 0, -1}) || c.moves[1] != (position{-55, -90, -1}) || c.moves[len(c.moves)-1] != park {
		t.Fatal(c.moves)
	}
	var first, second bool
	for _, p := range c.moves {
		first = first || p[2] == 2
		second = second || p[2] == 3
	}
	if !first || !second {
		t.Fatal("expected each page's own depth", c.moves)
	}
}
