package motion

import (
	"testing"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/sheet"
)

func TestTravelSeparatesLiftAndXY(t *testing.T) {
	plan := Planner{Start: grbl.Position{1, 2, 0}, TravelFeed: 3000, ZFeed: 600, Lift: -1}
	for _, dx := range []float64{.2, 1, 19, 20, 100} {
		path := Path{Last: plan.Start}
		end := grbl.Position{1 + dx, 2, 0}
		plan.Travel(&path, end)
		if path.Last != end || len(path.Blocks) != 3 {
			t.Fatal(dx, path)
		}
		if path.Blocks[0].Target != (grbl.Position{1, 2, -1}) || path.Blocks[1].Target != (grbl.Position{end[0], 2, -1}) {
			t.Fatal(path)
		}
	}
}

func TestWritingEndsRaisedAboveLastPoint(t *testing.T) {
	origin := Origin{Grid: sheet.Point{X: 30, Y: 40}, Work: grbl.Position{5, -5, 1}}
	plan := Planner{Start: origin.Work, TravelFeed: 3000, WriteFeed: 1800, ZFeed: 600, Lift: -1}
	job := sheet.Job{Strokes: [][]sheet.Point{{{X: 35, Y: 42}, {X: 36, Y: 42}}}}
	ink := plan.WritingPath(&job, origin, 2)
	if ink.Last != (grbl.Position{11, -3, 0}) || ink.Blocks[len(ink.Blocks)-1].Stroke != 1 {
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
