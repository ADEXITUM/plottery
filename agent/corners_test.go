package main

import (
	"context"
	"io"
	"strings"
	"testing"
)

func TestSavedCornersInPanelAndSheet(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	if err := cornersCommand([]string{"-port", "com7", "-travel", "190,276"}); err != nil {
		t.Fatal(err)
	}
	profile, _, err := loadCorners("COM7")
	if err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]gridPoint{"TL": {23, 22}, "TR": {213, 22}, "BL": {23, 298}, "BR": {213, 298}} {
		t.Run(name, func(t *testing.T) {
			c := &sheetController{build: "1.3a.20221114:"}
			s, err := bindSheet(context.Background(), c)
			if err != nil {
				t.Fatal(err)
			}
			s.corners = profile
			p := manualPanel{s: s}
			job := sheetFile{Clip: sheetClip{"left", 14}, Paper: []gridPoint{{0, 0}, {210, 300}}, Home: &notebookPark, Strokes: [][]gridPoint{{{55, 66}, {57, 64}}}}
			if err = p.action(manualRequest{Action: "bind", Corner: name, Clip: job.Clip, Paper: job.Paper}); err != nil || p.at != want || len(c.moves) != 0 {
				t.Fatal(p.at, c.moves, err)
			}
			if err = p.action(manualRequest{Action: "down", Depth: 2}); err == nil {
				t.Fatal("pen down at corner")
			}
			s.scenario = true
			if err = sheetConsole(s, &job, strings.NewReader(name+"\nV\n0\n"), io.Discard); err != nil {
				t.Fatal(err)
			}
			end := position{notebookPark.X - want.X, notebookPark.Y - want.Y, 0}
			if c.pos != end {
				t.Fatal(c.pos, end)
			}
			for _, move := range c.moves {
				if move[2] != 0 {
					t.Fatal(move)
				}
			}
		})
	}
	if c, _, err := loadCorners("COM8"); err != nil || c.valid() {
		t.Fatal("profile leaked across ports", c, err)
	}
}

func TestUnsetOrBlockedCorner(t *testing.T) {
	if _, _, err := (cornerProfile{}).resolve("BL"); err == nil {
		t.Fatal("unknown corner available")
	}
	for _, blocked := range []struct {
		p    gridPoint
		clip sheetClip
	}{
		{gridPoint{7, 22}, sheetClip{Edge: "none"}}, {gridPoint{216, 306}, sheetClip{"bottom", 10}},
		{gridPoint{8, 22}, sheetClip{"left", 10}},
		{upperRightStop, sheetClip{"right", 14}},
	} {
		if cornerEntry(blocked.clip, blocked.p) == nil {
			t.Fatal(blocked)
		}
	}
	if err := cornerEntry(sheetClip{Edge: "none"}, gridPoint{modelBed.TipLeft, modelBed.TipTop}); err != nil {
		t.Fatal(err)
	}
}
