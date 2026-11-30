package main

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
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
}

func (c *sheetController) Read(p []byte) (int, error) { return c.reply.Read(p) }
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
		fmt.Fprint(&c.reply, "$3=7\n$5=1\n$13=0\n$20=0\n$21=0\n$22=0\n$100=80\n$101=80\nok\n")
	case strings.HasPrefix(line, "G21 G90 G94 G1 "):
		for _, v := range strings.Fields(line)[4:] {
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

func TestSegmentedStrokeUsesPlannerUntilLift(t *testing.T) {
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
		err = s.stroke(points, origin, 5, 600)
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
		if !strings.Contains(wire, " F600\nG21 G90 G94 G1") || !strings.HasSuffix(wire, "G4 P0\n?\n?\n?") {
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

func TestTouchWithSavedBtWriterTravel(t *testing.T) {
	c := &sheetController{build: "1.3a.20221114:", pins: "|Pn:XY"}
	s, err := bindSheet(context.Background(), c)
	if err != nil {
		t.Fatal(err)
	}
	job := sheetFile{Clip: sheetClip{"left", 14}}
	var out bytes.Buffer
	if err = sheetConsole(s, &job, strings.NewReader("100,150\n1\n5.1\n1\n5\n\n0\n"), &out); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(c.moves, []position{{0, 0, 5}, {0, 0, 0}}) {
		t.Fatal(c.moves)
	}
}

func TestCalibrationLine(t *testing.T) {
	origin := position{74, -79, 1}
	path := []position{{74, -79, 3}, {84, -79, 3}, {84, -79, 1}, origin}
	for _, test := range []struct {
		name, input, message string
		moves                []position
	}{
		{"confirmed", "30,10\n4\n2\n1\n0\n", "3 — написать лист", path},
		{"missed", "30,10\n4\n2\n\n3\n0\n", "Сначала проверьте касание", path},
		{"cancelled", "30,10\n4\n\n0\n", "Enter — отмена", nil},
		{"clamp", "188,10\n4\n0\n", "требуется 10 мм", nil},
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
			for _, line := range c.writes {
				if strings.HasPrefix(line, "G21 G90 G94 G1 ") {
					_, tail, _ := strings.Cut(line, " F")
					v, err := strconv.Atoi(tail)
					if err != nil {
						t.Fatal(line, err)
					}
					feeds = append(feeds, v)
				}
			}
			travel, write := tc.travel, tc.write
			want := []int{
				travel, travel, travel, travel, // raised rehearsal
				120, 120, // touch test
				travel, 120, write, write, 120, travel, // write and return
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
	job := sheetFile{Clip: sheetClip{"left", 14}, Strokes: [][]gridPoint{{{30, 10}, {31, 10}}}}
	var out bytes.Buffer
	if err = sheetConsole(s, &job, strings.NewReader("40,20\n5\n5\n4\n2\n1\n3\n0\n"), &out); err != nil {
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
	start := position{-111.296, -71.398, 0}
	for _, tc := range []struct {
		label, input, edge string
		depth, lastY       float64
		reject             bool
		moves              []position
	}{
		{"bind only", "R\n1\n2\n3\n4\n0\n", "left", 14, 30, false, nil},
		{"enter once", "216,22\n5\n5\n0\n", "left", 14, 30, false, []position{start}},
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
	base := `{"version":1,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"none","depth":14},"strokes":[[[25,10]]]} `
	for _, test := range []struct {
		from, to string
		valid    bool
	}{
		{"25,10", "25,10", true}, {"25,10", "20,10", false}, {"25,10", "30", false}, {"25,10", "30,null", false}, {"25,10", "25,10,11", false},
		{"25,10", "25,300", false}, {"25,10", "20.05,10", false}, {"none", "right", true}, {"none", "top", false},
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
