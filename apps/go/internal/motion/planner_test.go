package motion

import (
	"testing"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/sheet"
)

func TestTravelSeparatesLiftAndXY(t *testing.T) {
	plan := Planner{Start: grbl.Position{1, 2, 0}, TravelFeed: 3000, ZFeed: 600, Lift: -1}
	for _, tc := range []struct {
		dx     float64
		force  bool
		blocks int
	}{{19, false, 1}, {20, false, 3}, {1, true, 3}} {
		path := Path{Last: plan.Start}
		end := grbl.Position{1 + tc.dx, 2, 0}
		plan.Travel(&path, end, tc.force)
		if path.Last != end || len(path.Blocks) != tc.blocks {
			t.Fatal(tc, path)
		}
		if tc.blocks == 3 && (path.Blocks[0].Target != (grbl.Position{1, 2, -1}) || path.Blocks[1].Target != (grbl.Position{end[0], 2, -1})) {
			t.Fatal(path)
		}
	}
}

func TestWritingEndsRaisedAboveLastPoint(t *testing.T) {
	origin := Origin{Grid: sheet.Point{X: 30, Y: 40}, Work: grbl.Position{5, -5, 1}}
	plan := Planner{Start: origin.Work, TravelFeed: 3000, WriteFeed: 1800, ZFeed: 600, Lift: -1}
	job := sheet.Job{Strokes: [][]sheet.Point{{{X: 35, Y: 42}, {X: 36, Y: 42}}}}
	ink := plan.WritingPath(&job, origin, 2)
	if ink.Last != (grbl.Position{11, -3, 1}) || ink.Blocks[len(ink.Blocks)-1].Stroke != 1 {
		t.Fatal(ink)
	}
	dry := plan.DryRun(&job, origin)
	if dry.Last != origin.Work {
		t.Fatal(dry)
	}
	for _, block := range dry.Blocks {
		if block.Target[2] > origin.Work[2] {
			t.Fatal(block)
		}
	}
}
