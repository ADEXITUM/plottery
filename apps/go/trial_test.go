package main

import (
	"plottery.local/agent/internal/grbl"

	"bytes"
	"context"
	"fmt"
	"io"
	"reflect"
	"strings"
	"testing"
)

type trialReply struct{ command, reply string }
type trialController struct {
	script []trialReply
	writes []string
	queue  bytes.Buffer
}

func (c *trialController) Write(data []byte) (int, error) {
	command := string(data)
	c.writes = append(c.writes, command)
	if len(c.script) == 0 || c.script[0].command != command {
		return 0, fmt.Errorf("unexpected command %q", command)
	}
	c.queue.WriteString(c.script[0].reply)
	c.script = c.script[1:]
	return len(data), nil
}
func (c *trialController) Read(data []byte) (int, error) { return c.queue.Read(data[:3]) }
func simulate(t *testing.T, trial string, device *trialController, initial string) error {
	t.Helper()
	p, err := (trialOptions{name: trial}).plan()
	if err != nil {
		return err
	}
	st, err := grbl.ParseStatus(initial, "")
	if err != nil {
		return err
	}
	s := trialSession{port: device, reader: grbl.Reader{Port: device}, ctx: context.Background()}
	return s.run(p, st, io.Discard)
}
func TestDryRunSquare(t *testing.T) {
	device := trialController{}
	initial := "<Idle|WPos:74.704,-79.398,0.000|Bf:15,128>"
	device.script = append(device.script, trialReply{"$$\n", "$10=2\n$13=0\nok\n"})
	x, y := 74.704, -79.398
	for i, d := range []step{{20, 0}, {0, 20}, {-20, 0}, {0, -20}} {
		start := fmt.Sprintf("<Idle|WPos:%.3f,%.3f,0>\n", x, y)
		x += float64(d.DX)
		y += float64(d.DY)
		command := []string{"$J=G21 G91 X20 F120\n", "$J=G21 G91 Y20 F120\n", "$J=G21 G91 X-20 F120\n", "$J=G21 G91 Y-20 F120\n"}[i]
		device.script = append(device.script, trialReply{"?", start}, trialReply{command, "ok\n"},
			trialReply{"?", fmt.Sprintf("<Idle|WPos:%.3f,%.3f,0>\n", x, y)})
	}
	if err := simulate(t, "square", &device, initial); err != nil || len(device.script) != 0 {
		t.Fatal(err, device.script)
	}
}

func TestDryRunBlocksBeforeMovement(t *testing.T) {
	observed := "<Idle|WPos:0,0,0|Pn:XY>"
	opts := trialOptions{name: "square", observed: observed}
	if err := opts.run(""); err == nil || !strings.Contains(err.Error(), "Pn:XY") {
		t.Fatal(err)
	}
	for _, scenario := range []struct {
		initial string
		script  []trialReply
	}{
		{observed, nil}, {"<Alarm|WPos:0,0,0>", nil}, {"<Idle|MPos:NaN,0,0>", nil},
		{"<Idle|WPos:0,0,0>", []trialReply{{"$$\n", "$13=1\nok\n"}}},
		{"<Idle|WPos:0,0,0>", []trialReply{{"$$\n", "$13=0\nok\n"}, {"?", "<Idle|WPos:0,0,0|Pn:Y>\n"}}},
		{"<Idle|WPos:0,0,0>", []trialReply{{"$$\n", "$13=0\nok\n"}, {"?", "<Idle|WPos:3,0,0>\n"}}},
	} {
		c := trialController{script: scenario.script}
		if err := simulate(t, "x", &c, scenario.initial); err == nil {
			t.Fatal(scenario)
		}
		for _, w := range c.writes {
			if strings.HasPrefix(w, "$J=") {
				t.Fatal(c.writes)
			}
		}
	}
}

func TestDirectionWaitsForReportedEndAndReturn(t *testing.T) {
	start := "<Idle|MPos:5,8,3>\n"
	device := trialController{script: []trialReply{
		{"$$\n", "$13=0\nok\n"},
		{"?", start}, {"$J=G21 G91 Y2 F120\n", "ok\n"},
		{"?", start}, {"?", "<Jog|MPos:5,9.6,3>\n"}, {"?", "<Idle|MPos:5,10,3>\n"},
		{"?", "<Idle|MPos:5,10,3>\n"}, {"$J=G21 G91 Y-2 F120\n", "ok\n"},
		{"?", "<Jog|MPos:5,8.7,3>\n"}, {"?", start},
	}}
	if err := simulate(t, "y", &device, strings.TrimSpace(start)); err != nil || len(device.script) != 0 {
		t.Fatal(err, device.writes)
	}
}

func TestJogUncertaintyNeverResends(t *testing.T) {
	for _, tc := range []struct{ ack, report string }{
		{"", ""}, {"error:15\n", ""}, {"Grbl 1.3a\n", ""}, {"unexpected\n", ""},
		{"ok\n", "<Jog|WPos:1,0,0|Pn:X>\n"}, {"ok\n", "<Idle|WPos:2,0,1>\n"},
		{"ok\n", "<Idle|MPos:2,0,0>\n"}, {"ok\n", "<Door:0|WPos:1,0,0>\n"},
		{"ok\n", ""},
	} {
		initial := "<Idle|WPos:0,0,0>"
		c := trialController{script: []trialReply{{"$$\n", "$13=0\nok\n"}, {"?", initial + "\n"}, {"$J=G21 G91 X2 F120\n", tc.ack}}}
		if tc.ack == "ok\n" {
			c.script = append(c.script, trialReply{"?", tc.report})
		}
		c.script = append(c.script, trialReply{"\x85", ""})
		if err := simulate(t, "x", &c, initial); err == nil || len(c.script) != 0 {
			t.Fatal(tc, err, c.writes)
		}
	}
}

func TestPlanUsesPhysicalGridAndClip(t *testing.T) {
	p, err := (trialOptions{name: "x"}).plan()
	if err != nil || p.Start != [2]float64{100, 150} || p.Grid != 10 || p.Depth != 0 || p.ClipEdge != "none" || !reflect.DeepEqual(p.Steps, []step{{2, 0}, {-2, 0}}) {
		t.Fatal(p, err)
	}
	for _, o := range []trialOptions{
		{name: "square", start: "28,150"}, {name: "x", start: "10,150"}, {name: "y", start: "0,0", edge: "none"},
		{name: "square", start: "100,NaN"}, {name: "square", depth: -1}, {name: "y", edge: "none", depth: 14},
	} {
		if _, err := o.plan(); err == nil {
			t.Fatal(o)
		}
	}
	if _, err := (trialOptions{name: "square", start: "40.1,150", edge: "right"}).plan(); err != nil {
		t.Fatal(err)
	}
	if _, err := (trialOptions{name: "x", start: "15.5,150", edge: "left", depth: 13.5}).plan(); err == nil {
		t.Fatal("trial would touch the edge of the 13.5 mm clamp")
	}
	for _, edge := range []string{"none", "left", "right", "unknown"} {
		if _, err := (trialOptions{name: "square", start: "28,150", edge: edge}).plan(); err == nil {
			t.Fatalf("square envelope touches the stand with clamp %s", edge)
		}
	}
}

func TestBtWriterCenter(t *testing.T) {
	o := trialOptions{name: "x", start: "100,150", btwriterCenter: true}
	p, err := o.plan()
	if err != nil {
		t.Fatal(err)
	}
	const idle = "<Idle|WPos:0,0,0|Pn:XY>"
	const end = "<Idle|WPos:2,0,0|Pn:XY>\n"
	const settings = "$3=7\n$5=1\n$13=0\n$20=0\n$21=0\n$22=0\n$100=80.000\n$101=80.000\nok\n"
	makeScript := func() []trialReply {
		return []trialReply{
			{"$$\n", settings}, {"?", idle + "\n"}, {"$J=G21 G91 X2 F120\n", "ok\n"}, {"?", end},
			{"?", end}, {"$J=G21 G91 X-2 F120\n", "ok\n"}, {"?", idle + "\n"},
		}
	}
	for _, tc := range []struct {
		name        string
		slot        int
		reply       string
		motionCount int
	}{
		{"stable", -1, "", 2},
		{"missing settings", 0, strings.Replace(settings, "$5=1\n", "", 1), 0},
		{"changed setting", 0, strings.Replace(settings, "$21=0", "$21=1", 1), 0},
		{"unexpected pins before", 1, "<Idle|WPos:0,0,0|Pn:X>\n", 0},
		{"disappearing pins while jogging", 3, "<Jog|WPos:1,0,0>\n", 1},
		{"extra pin before return", 4, "<Idle|WPos:2,0,0|Pn:XYZ>\n", 1},
		{"ambiguous return", 6, "<Idle|WPos:0,0,0|Pn:XY|Pn:X>\n", 2},
	} {
		t.Run(tc.name, func(t *testing.T) {
			st, pins, err := p.initial(grbl.Report{Build: "1.3a.20221114:", Status: idle})
			if err != nil {
				t.Fatal(err)
			}
			c := trialController{script: makeScript()}
			if tc.slot >= 0 {
				c.script[tc.slot].reply = tc.reply
			}
			s := trialSession{port: &c, reader: grbl.Reader{Port: &c}, ctx: context.Background(), expectedPins: pins}
			err = s.run(p, st, io.Discard)
			if (err == nil) != (tc.slot < 0) {
				t.Fatal(tc.name, err)
			}
			moves := 0
			for _, line := range c.writes {
				if strings.HasPrefix(line, "$J=") {
					moves++
				}
			}
			if moves != tc.motionCount {
				t.Fatal(tc.name, c.writes)
			}
			if (tc.slot == 3 || tc.slot == 6) && c.writes[len(c.writes)-1] != "\x85" {
				t.Fatal("missing cancellation", c.writes)
			}
		})
	}
	for _, build := range []grbl.Report{
		{Build: "1.3a.20220101:", Status: idle}, {Build: "1.3a.20221114:", Machine: "other", Status: idle},
		{Build: "1.3a.20221114:", Status: "<Idle|WPos:0,0,0>"}, {Build: "1.3a.20221114:", Status: "<Idle|WPos:0,0,0|Pn:YX>"},
	} {
		if _, _, err := p.initial(build); err == nil {
			t.Fatal(build)
		}
	}
	for _, bad := range []trialOptions{
		{name: "square", btwriterCenter: true}, {name: "x", start: "49,150", btwriterCenter: true},
	} {
		if _, err := bad.plan(); err == nil {
			t.Fatal(bad)
		}
	}
}
