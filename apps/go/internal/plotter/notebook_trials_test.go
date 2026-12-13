package plotter

import (
	"context"
	"io"
	"path/filepath"
	"strings"
	"testing"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

func TestNotebookTrialsReturnToPark(t *testing.T) {
	for _, name := range []string{"contact", "text", "rosette", "lighthouse", "rows", "gap"} {
		for _, face := range []string{"lower", "upper"} {
			t.Run(name+"-"+face, func(t *testing.T) {
				job, err := sheet.Load(filepath.Join("..", "..", "..", "..", "tests", "plotter", "jobs", name+"-"+face+".plottery.json"))
				if err != nil {
					t.Fatal(err)
				}
				if job.Home == nil || *job.Home != sheet.NotebookPark || job.Face != face {
					t.Fatal("wrong placement")
				}
				lo, hi := job.InkBounds()
				if len(job.Paper) != 2 || lo.Y < job.Paper[0].Y+19.49 || hi.Y > job.Paper[1].Y-19.49 {
					t.Fatal("trajectory enters a side margin", lo, hi)
				}
				c := &sheetController{build: "1.3a.20221114:"}
				s, err := bindSheet(context.Background(), c)
				if err != nil {
					t.Fatal(err)
				}
				s.travelFeed, s.writeFeed, s.zFeed, s.lift = 5000, 5000, 1200, -1.5
				if name == "gap" {
					err = gapConsole(s, job, strings.NewReader("1\n1\n"+strings.Repeat("+\n", len(job.Strokes))), io.Discard)
					if !strings.Contains(strings.Join(c.writes, "\n"), "F5000") {
						t.Fatal("missing requested XY travel feed")
					}
				} else {
					last := 0
					err = s.follow(job, motion.Origin{Grid: sheet.NotebookPark, Work: s.current}, 1, func(i int) { last = i })
					if last != len(job.Strokes) {
						t.Fatalf("transmitted %d of %d strokes", last, len(job.Strokes))
					}
				}
				if err != nil || s.current != (grbl.Position{}) {
					t.Fatal(s.current, err)
				}
			})
		}
	}
}

func TestLighthouseFirstInkFromCornerAndPark(t *testing.T) {
	job, err := sheet.Load(filepath.Join("..", "..", "..", "..", "tests", "plotter", "jobs", "lighthouse-lower.plottery.json"))
	if err != nil {
		t.Fatal(err)
	}
	// The page is rotated. Writing right moves towards smaller bed Y.
	redY := job.Paper[1].Y - 18
	for key, start := range map[string]sheet.Point{"TR": sheet.UpperRightStop, "N": sheet.NotebookPark} {
		t.Run(key, func(t *testing.T) {
			work := grbl.Position{74.704, -69.398, 0}
			c := &sheetController{build: "1.3a.20221114:", pos: work}
			s, err := bindSheet(context.Background(), c)
			if err != nil {
				t.Fatal(err)
			}
			s.scenario = true
			s.penSetting = penSetting(filepath.Join(t.TempDir(), "trial.depth-mm"))
			if err = s.penSetting.forFace(job.Face).save(1); err != nil {
				t.Fatal(err)
			}
			if err = sheetConsole(s, job, strings.NewReader(key+"\nP\n"), io.Discard); err != nil {
				t.Fatal(err)
			}
			for _, p := range c.moves {
				if p[2] == 1 {
					first := grbl.Position{start.X + p[0] - work[0], start.Y + p[1] - work[1], 0}
					target := job.Strokes[0][0]
					if !near(first, grbl.Position{target.X, target.Y, 0}) {
						t.Fatalf("first contact %v differs from job %v", first, target)
					}
					gap := redY - first[1]
					if gap < 1.5 || gap >= 5 {
						t.Fatalf("first ink %.2f mm from red rule, expected within the first 5 mm cell", gap)
					}
					return
				}
			}
			t.Fatal("no pen contact")
		})
	}
}

func TestScenarioActions(t *testing.T) {
	job, err := sheet.Load(filepath.Join("..", "..", "..", "..", "tests", "plotter", "jobs", "contact-lower.plottery.json"))
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ name, input string }{
		{"number", "2\nS\n\n0\n"},
		{"start", "K\n0\n"},
		{"air", "V\n0\n"},
		{"ink", "P\n"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := &sheetController{build: "1.3a.20221114:"}
			s, err := bindSheet(context.Background(), c)
			if err != nil {
				t.Fatal(err)
			}
			s.scenario = true
			s.penSetting = penSetting(filepath.Join(t.TempDir(), "trial.depth-mm"))
			if err = s.penSetting.forFace(job.Face).save(1); err != nil {
				t.Fatal(err)
			}
			if err = sheetConsole(s, job, strings.NewReader("N\n"+tc.input), io.Discard); err != nil {
				t.Fatal(err)
			}
			touched := false
			for _, p := range c.moves {
				touched = touched || p[2] > 0
			}
			if touched != (tc.name == "ink") || (len(c.moves) == 0) != (tc.name == "number") {
				t.Fatal("unexpected motion", len(c.moves), touched)
			}
			var end grbl.Position
			if tc.name == "start" {
				end = (motion.Origin{Grid: sheet.NotebookPark}).Target(job.Strokes[0][0], 0)
			}
			if !near(c.pos, end) {
				t.Fatal("wrong final position", c.pos, end)
			}
		})
	}
}

func TestHatchingBothPagesInOneRun(t *testing.T) {
	var jobs []*sheet.Job
	for _, face := range []string{"lower", "upper"} {
		job, err := sheet.Load(filepath.Join("..", "..", "..", "..", "tests", "plotter", "jobs", "hatch-"+face+".plottery.json"))
		if err != nil {
			t.Fatal(err)
		}
		jobs = append(jobs, job)
		if len(job.Strokes) != 2 {
			t.Fatal("expected two continuous hatches", face)
		}
		if job.Paper[0] != (sheet.Point{X: 30, Y: 40}) {
			t.Fatal("incorrect alignment mark")
		}
		for i, stroke := range job.Strokes {
			lo, hi := (&sheet.Job{Strokes: [][]sheet.Point{stroke}}).InkBounds()
			left, right := job.Paper[0].X+5, job.Paper[1].X-5
			if i == 0 && face == "lower" {
				left = job.Paper[0].X + 19.5
			}
			if i == 0 && face == "upper" {
				right = job.Paper[1].X - 19.5
			}
			if lo != (sheet.Point{X: left, Y: 45}) || hi != (sheet.Point{X: right, Y: 246.25}) {
				t.Fatal(face, i, "incorrect hatch limits", lo, hi)
			}
		}
	}
	if !sheet.UprightHatchPair(jobs[0], jobs[1]) || sheet.UprightHatchPair(jobs[1], jobs[0]) {
		t.Fatal("invalid hatch queue")
	}
	for _, tc := range []struct {
		name, keys string
		rightDepth float64
	}{
		{"ink", "P\n1\n1\n1\n", 2}, {"air", "V\nK\n1\n1\n1\n", 2}, {"unconfigured right", "P\n0\n", 0},
		{"stop after writing areas", "P\n1\n0\n", 2},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := &sheetController{build: "1.3a.20221114:", pos: grbl.Position{sheet.UpperRightStop.X, sheet.UpperRightStop.Y, 0}}
			s, err := bindSheet(context.Background(), c)
			if err != nil {
				t.Fatal(err)
			}
			s.scenario = true
			s.penSetting = penSetting(filepath.Join(t.TempDir(), "pen"))
			s.liftSetting = penSetting(string(s.penSetting) + ".lift")
			for file, value := range map[penSetting]float64{s.liftSetting: -1, s.penSetting.forFace("lower"): 1, s.penSetting.forFace("upper"): tc.rightDepth} {
				if err = file.save(value); err != nil {
					t.Fatal(err)
				}
			}
			if err = sheetConsole(s, jobs[0], strings.NewReader("TR\n"+tc.keys), io.Discard, jobs[1]); err != nil {
				t.Fatal(err)
			}
			if tc.rightDepth == 0 {
				if len(c.moves) != 0 {
					t.Fatal("moved before validating both contact depths")
				}
				return
			}
			// Look for each end in transmission order, including its own face's contact depth.
			cursor := 0
			for i, pass := range [][2]int{{0, 0}, {1, 0}, {1, 1}, {0, 1}} {
				job := jobs[pass[0]]
				stroke := job.Strokes[pass[1]]
				last := stroke[len(stroke)-1]
				z := -1.
				if tc.name != "air" {
					z = 1
					if job.Face == "upper" {
						z = 2
					}
				}
				target := grbl.Position{last.X, last.Y, z}
				found := false
				for cursor < len(c.moves) {
					move := c.moves[cursor]
					cursor++
					if tc.name == "air" && move[2] > 0 {
						t.Fatal("contact during dry run", move)
					}
					if move == target {
						found = true
						break
					}
				}
				if tc.name == "stop after writing areas" && i == 2 {
					if found {
						t.Fatal("entered margins after stop")
					}
					break
				}
				if !found {
					t.Fatal("missing end of stroke", job.Face, target)
				}
			}
			if c.pos != (grbl.Position{30, 30, 0}) {
				t.Fatal("wrong final park", c.pos)
			}
		})
	}
}
