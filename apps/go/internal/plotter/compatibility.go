package plotter

import (
	"context"
	"errors"
	"math"

	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

// A fixed air trace, never a user job. All targets are checked before the lift.
// Finish above the first point inside the bed, never drive back into the stop.
func (d *Service) testCircle() error {
	return d.start("circle", func(context.Context) (string, error) {
		p := d.panel
		if p == nil || !p.bound || p.down || !p.s.candidate || p.s.candidateLift == 0 ||
			p.s.circleDone || d.liftReady || p.at != sheet.UpperRightStop || !near(p.s.current, p.origin.Work) {
			return "", errors.New("сначала подтвердите подъём у верхнего правого упора")
		}
		s := p.s
		path := motion.Path{Last: s.current}
		path.Move(p.origin.Target(p.at, s.candidateLift), touchFeed)
		var point sheet.Point
		for i := 0; i <= 32; i++ {
			a := math.Pi * float64(i%32) / 16
			point = sheet.Point{X: p.at.X - 8 + 4*math.Cos(a), Y: p.at.Y + 8 + 4*math.Sin(a)}
			if !s.corners.inside(point) {
				return "", errors.New("для пробы нужно 13 мм свободного хода влево и вниз")
			}
			path.Move(p.origin.Target(point, s.candidateLift), 360)
		}
		if err := d.prepareMove(); err != nil {
			return "", err
		}
		if err := s.stream(path, nil); err != nil {
			return "", motionError(err)
		}
		p.at, p.fromCorner, s.circleDone = point, false, true
		return "Подтвердите движение по кругу.", nil
	})
}
