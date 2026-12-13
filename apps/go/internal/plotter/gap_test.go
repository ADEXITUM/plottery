package plotter

import (
	"plottery.local/agent/internal/grbl"

	"plottery.local/agent/internal/sheet"

	"context"
	"io"
	"strings"
	"testing"
)

func TestGapStopsAtObservationAndKeepsXYRaised(t *testing.T) {
	for _, tc := range []struct {
		input string
		count int
		end   grbl.Position
	}{
		{"\n", 0, grbl.Position{}},
		{"1\n1\n0\n", 2, grbl.Position{20, 30, -1.5}},
		{"1\n1\nзацеп\n", 2, grbl.Position{20, 30, -1.5}},
		{"1\n1\n+\n2,1\n", 5, grbl.Position{}},
	} {
		c := &sheetController{build: "1.3a.20221114:", pins: "|Pn:XY"}
		s, err := bindSheet(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		s.lift = -1.5
		job := sheet.Job{Strokes: [][]sheet.Point{{{X: 50, Y: 60}}, {{X: 65, Y: 75}}}}
		if err = gapConsole(s, &job, strings.NewReader(tc.input), io.Discard); err != nil {
			t.Fatal(err)
		}
		if len(c.moves) != tc.count || s.current != tc.end {
			t.Fatal(tc.input, c.moves, s.current)
		}
		var prev grbl.Position
		for _, p := range c.moves {
			if (p[0] != prev[0] || p[1] != prev[1]) && (prev[2] != s.lift || p[2] != s.lift) {
				t.Fatal("XY outside transport height", prev, p)
			}
			prev = p
		}
	}
}
