package plotter

import (
	"errors"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

func (s *sheetSession) planner() motion.Planner {
	return motion.Planner{Start: s.current, TravelFeed: s.travelFeed, WriteFeed: s.writeFeed, ZFeed: s.zFeed, Lift: s.lift}
}

func (s *sheetSession) travelTo(target grbl.Position) error {
	path := motion.Path{Last: s.current}
	s.planner().Travel(&path, target, true)
	return s.stream(path, nil)
}

func (s *sheetSession) follow(job *sheet.Job, origin motion.Origin, depth float64, progress func(int)) error {
	if !job.Clip.Allows(origin.Grid) {
		return errors.New("точка привязки вне свободной части сетки")
	}

	plan := s.planner()
	if depth == 0 {
		return s.stream(plan.DryRun(job, origin), progress)
	}
	path := plan.WritingPath(job, origin, depth)
	plan.Travel(&path, origin.Work, true)
	return s.stream(path, progress)
}
