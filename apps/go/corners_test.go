package main

import (
	"plottery.local/agent/internal/grbl"

	"plottery.local/agent/internal/sheet"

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
	for name, want := range map[string]sheet.Point{"TL": {X: 23, Y: 22}, "TR": {X: 213, Y: 22}, "BL": {X: 23, Y: 298}, "BR": {X: 213, Y: 298}} {
		t.Run(name, func(t *testing.T) {
			c := &sheetController{build: "1.3a.20221114:"}
			s, err := bindSheet(context.Background(), c)
			if err != nil {
				t.Fatal(err)
			}
			s.corners = profile
			p := manualPanel{s: s}
			job := sheet.Job{Clip: sheet.Clip{Edge: "left", Depth: 14}, Paper: []sheet.Point{{X: 0, Y: 0}, {X: 210, Y: 300}}, Home: &sheet.NotebookPark, Strokes: [][]sheet.Point{{{X: 55, Y: 66}, {X: 57, Y: 64}}}}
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
			end := grbl.Position{sheet.NotebookPark.X - want.X, sheet.NotebookPark.Y - want.Y, 0}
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
		p    sheet.Point
		clip sheet.Clip
	}{
		{sheet.Point{X: 7, Y: 22}, sheet.Clip{Edge: "none"}}, {sheet.Point{X: 216, Y: 306}, sheet.Clip{Edge: "bottom", Depth: 10}},
		{sheet.Point{X: 8, Y: 22}, sheet.Clip{Edge: "left", Depth: 10}},
		{sheet.UpperRightStop, sheet.Clip{Edge: "right", Depth: 14}},
	} {
		if cornerEntry(blocked.clip, blocked.p) == nil {
			t.Fatal(blocked)
		}
	}
	if err := cornerEntry(sheet.Clip{Edge: "none"}, sheet.Point{X: sheet.Bed.TipLeft, Y: sheet.Bed.TipTop}); err != nil {
		t.Fatal(err)
	}
}
