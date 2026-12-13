package plotter

import (
	"errors"
	"fmt"

	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

type manualRequest struct {
	Action string        `json:"action"`
	Corner string        `json:"corner"`
	X      *float64      `json:"x"`
	Y      *float64      `json:"y"`
	Depth  float64       `json:"depth"`
	Feed   int           `json:"feed"`
	Clip   sheet.Clip    `json:"clip"`
	Paper  []sheet.Point `json:"paper"`
}
type manualReply struct {
	OK     bool    `json:"ok"`
	Error  string  `json:"error,omitempty"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Down   bool    `json:"down"`
	Closed bool    `json:"closed,omitempty"`
}
type manualPanel struct {
	s           *sheetSession
	origin      motion.Origin
	at          sheet.Point
	bound, down bool
	fromCorner  bool
	job         sheet.Job
}

func (p *manualPanel) raise() error {
	if !p.down {
		return nil
	}
	if err := p.s.move(p.origin.Target(p.at, 0), touchFeed); err != nil {
		return err
	}
	p.down = false
	return nil
}

func (p *manualPanel) bindAt(point sheet.Point, fromCorner bool) {
	p.origin = motion.Origin{Grid: point, Work: p.s.current}
	p.at, p.bound, p.down = point, true, false
	p.fromCorner = fromCorner
}

func (p *manualPanel) action(r manualRequest) (err error) {
	rightPark := r.Action == "parkRight"
	if rightPark {
		r.Action = "park"
	}
	var pt sheet.Point
	if r.Action == "bind" && r.Corner != "" {
		var ok bool
		pt, ok, err = p.s.corners.resolve(r.Corner)
		if err != nil {
			return err
		}
		if !ok {
			return errors.New("неизвестный угол")
		}
	} else if r.Action == "bind" || r.Action == "move" || r.Action == "correct" {
		if r.X == nil || r.Y == nil {
			return errors.New("нужны X и Y по сетке")
		}
		pt = sheet.Point{X: *r.X, Y: *r.Y}
	}
	if r.Action == "bind" {
		if p.bound {
			return errors.New("для новой привязки закройте текущее соединение")
		}
		switch r.Clip.Edge {
		case "none":
		case "left", "right", "top", "bottom":
			if r.Clip.Depth <= 0 || r.Clip.Depth > 100 {
				return errors.New("проверьте выступ зажима")
			}
		default:
			return errors.New("укажите положение зажима")
		}
		if len(r.Paper) != 2 || r.Paper[0].X >= r.Paper[1].X || r.Paper[0].Y >= r.Paper[1].Y {
			return errors.New("проверьте размеры выбранной страницы")
		}
		// The operator may be at the exposed right edge. Only the measured
		// upper-right entry and an inward leg to the free area are allowed.
		rightEntry := pt.X >= float64(sheet.Bed.GridWidth)-sheet.Tolerance && pt.X <= sheet.UpperRightStop.X && pt.Y >= sheet.Bed.TipTop && pt.Y <= sheet.Bed.TipTop+3 && cornerEntry(r.Clip, pt) == nil
		if r.Corner != "" {
			if err = cornerEntry(r.Clip, pt); err != nil {
				return err
			}
		} else if !rightEntry && !r.Clip.Allows(pt) {
			return errors.New("точка привязки вне рабочей зоны")
		}
		p.bindAt(pt, r.Corner != "")
		p.job = sheet.Job{Version: 2, Clip: r.Clip, Paper: r.Paper}
		return nil
	}
	if !p.bound {
		return errors.New("сначала привяжите поднятый кончик по сетке")
	}
	if r.Action == "correct" {
		if p.down || !p.job.Clip.Allows(pt) || (p.fromCorner && !p.s.corners.inside(pt)) {
			return errors.New("привязка требует поднятого кончика в рабочей зоне")
		}
		if err = p.s.checkPosition(); err != nil {
			p.bound = false
			return err
		}
		p.origin = motion.Origin{Grid: pt, Work: p.s.current}
		p.at = pt
		return nil
	}
	if r.Action == "park" {
		pt = sheet.NotebookPark
		if rightPark {
			pt = sheet.DesktopPark
		}
	}
	if (r.Action == "park" || r.Action == "move") && (!p.job.Clip.Allows(pt) || (p.fromCorner && !p.s.corners.inside(pt))) {
		return errors.New("цель попала на зажим, в слепую зону или за край стола")
	}
	if r.Feed == 0 {
		r.Feed = 3000
	}
	if !validXYFeed(float64(r.Feed)) {
		return errors.New("скорость XY должна быть от 1 до 5000 мм/мин")
	}
	if r.Action == "down" && (!p.job.OnPaper(p.at) || !p.job.Clip.Allows(p.at) || r.Depth == 0 || (p.fromCorner && !p.s.corners.inside(p.at))) {
		return errors.New("для опускания укажите ход над выбранной страницей")
	}
	if r.Action == "down" {
		if _, e := parsePenDepth(fmt.Sprint(r.Depth)); e != nil {
			return e
		}
		if p.down {
			return errors.New("сначала поднимите ручку")
		}
	}
	if err = p.s.checkPosition(); err != nil {
		p.bound = false
		return err
	}
	switch r.Action {
	case "move", "park":
		if err = p.raise(); err == nil {
			if rightPark {
				err = p.s.travelTo(p.origin.Target(pt, 0))
			} else {
				err = p.s.move(p.origin.Target(pt, 0), r.Feed)
			}
		}
		if err == nil {
			p.at = pt
		}
	case "up", "close":
		err = p.raise()
	case "down":
		err = p.s.move(p.origin.Target(p.at, r.Depth), touchFeed)
		if err == nil {
			p.down = true
		}
	default:
		return errors.New("неизвестное действие каретки")
	}
	if err != nil {
		p.bound = false
	}
	return err
}
