package motion

import (
	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/sheet"
)

type Origin struct {
	Grid sheet.Point
	Work grbl.Position // raised pen, current WPos, bound for this USB connection only
}

func (o Origin) Target(p sheet.Point, z float64) grbl.Position {
	return grbl.Position{o.Work[0] + p.X - o.Grid.X, o.Work[1] + p.Y - o.Grid.Y, o.Work[2] + z}
}

// Planner snapshots the confirmed start and feed settings for one stream.
type Planner struct {
	Start                        grbl.Position
	TravelFeed, WriteFeed, ZFeed int
	Lift                         float64
}

// A clearance move consists of separate vertical and horizontal legs. Never
// descend while the pen is still crossing the paper. The signed extra lift is
// relative to the normal raised reference, independent of the contact depth.
func (s Planner) MoveRaised(path *Path, target grbl.Position) {
	path.Move(grbl.Position{path.Last[0], path.Last[1], target[2]}, s.ZFeed)
	path.Move(target, s.TravelFeed)
}

// Console navigation returns to its reference height at the destination.
func (s Planner) Travel(path *Path, target grbl.Position) {
	if path.Last[0] != target[0] || path.Last[1] != target[1] {
		raised := target
		raised[2] += s.Lift
		s.MoveRaised(path, raised)
	}
	path.Move(target, s.ZFeed)
}

func (s Planner) DryRun(job *sheet.Job, origin Origin) Path {
	path := Path{Last: s.Start}
	// For a frame or dry run stay at clearance through every corner.
	s.MoveRaised(&path, origin.Target(origin.Grid, s.Lift))
	for i, line := range job.Strokes {
		for _, p := range line {
			path.Move(origin.Target(p, s.Lift), s.TravelFeed)
		}
		if len(path.Blocks) > 0 {
			path.Blocks[len(path.Blocks)-1].Stroke = i + 1
		}
	}
	path.Move(origin.Target(origin.Grid, s.Lift), s.TravelFeed)
	path.Move(origin.Work, s.ZFeed)

	return path
}

// The tip may almost touch the sheet at the binding height. All traverses,
// including sub-cell gaps and pause boundaries, use the tested clearance.
func (s Planner) WritingPath(job *sheet.Job, origin Origin, depth float64) Path {
	path := Path{Last: s.Start}
	for i, line := range job.Strokes {
		s.MoveRaised(&path, origin.Target(line[0], s.Lift))
		path.Move(origin.Target(line[0], depth), s.ZFeed)
		for _, point := range line[1:] {
			path.Move(origin.Target(point, depth), s.WriteFeed)
		}
		path.Move(origin.Target(line[len(line)-1], s.Lift), s.ZFeed)
		if len(path.Blocks) > 0 {
			path.Blocks[len(path.Blocks)-1].Stroke = i + 1
		}
	}
	return path
}
