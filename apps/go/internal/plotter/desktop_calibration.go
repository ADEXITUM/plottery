package plotter

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"slices"
	"time"

	"plottery.local/agent/internal/sheet"
)

// A contact trial draws one fixed 2 mm circle with the candidate depth.
// Paper geometry is checked exactly as for a print job.
func (d *Service) ProbePaperContact(raw string, distance float64) error {
	if !(distance >= .1 && distance <= 10) {
		return errors.New("укажите ход до касания от 0,1 до 10 мм")
	}
	var probe struct {
		Face   string        `json:"face"`
		Center *sheet.Point  `json:"center"`
		Paper  []sheet.Point `json:"paper"`
		Clip   sheet.Clip    `json:"clip"`
		InkTop float64       `json:"inkTop"`
	}
	if len(raw) > 1024 || json.Unmarshal([]byte(raw), &probe) != nil || probe.Center == nil || !slices.Contains(sheet.PaperFaces, probe.Face) {
		return errors.New("не удалось определить место пробного кружка")
	}
	const segments = 16
	line := make([]sheet.Point, 0, segments+1)
	for i := range segments {
		angle := 2 * math.Pi * float64(i) / segments
		line = append(line, sheet.Point{X: probe.Center.X + math.Cos(angle), Y: probe.Center.Y + math.Sin(angle)})
	}
	line = append(line, line[0])
	job := sheet.Job{Version: 2, Device: "BtWriter", Space: "grid-mm-right-down",
		Paper: probe.Paper, Clip: probe.Clip, InkTop: probe.InkTop, Home: &sheet.DesktopPark, Strokes: [][]sheet.Point{line}}
	if err := job.Validate(); err != nil {
		return err
	}

	return d.start("contact", func(_ context.Context) (string, error) {
		p := d.panel
		if p == nil || !p.bound || !d.liftReady || d.name == simulatorName {
			return "", errors.New("подключите плоттер, запомните положение и сохраните подъём ручки")
		}
		if err := p.s.corners.checkJob(&job); err != nil {
			return "", err
		}
		if err := p.departure(job.Clip); err != nil {
			return "", err
		}
		s := p.s
		lift := s.lift
		var err error
		if !d.volatile {
			lift, err = s.liftSetting.load()
		}
		if err != nil || !(math.Abs(lift) >= .1 && math.Abs(lift) <= 5) {
			return "", errors.New("для пробы нужен сохранённый подъём ручки")
		}
		s.lift = lift
		depth := -math.Copysign(distance, lift)
		d.checked = [32]byte{}
		if err := d.prepareMove(); err != nil {
			return "", err
		}
		if err := p.moveRaised(line[0]); err != nil {
			return "", motionError(err)
		}
		p.at, p.down = line[0], false
		writeFeed, zFeed := s.writeFeed, s.zFeed
		s.writeFeed, s.zFeed = touchFeed, touchFeed
		err = s.stream(s.planner().WritingPath(&job, p.origin, depth), nil)
		s.writeFeed, s.zFeed = writeFeed, zFeed
		if err != nil {
			return "", motionError(err)
		}
		if err := s.travelTo(p.origin.Target(sheet.DesktopPark, 0)); err != nil {
			return "", motionError(err)
		}
		p.at, p.down = sheet.DesktopPark, false
		if d.volatile {
			s.trialDepth, s.trialFace = depth, probe.Face
		}
		return "Ручка в парковке. Проверьте, замкнулся ли пробный кружок.", d.rememberPosition()
	})
}

// Make one Z-only excursion and return to the verified height. The operator
// observes the direction before the candidate can become a saved calibration.
func (d *Service) ProbePenLift(lift float64) error {
	if math.IsNaN(lift) || math.Abs(lift) < .1 || math.Abs(lift) > 5 {
		return errors.New("укажите ход подъёма от 0,1 до 5 мм")
	}
	return d.start("lift", func(ctx context.Context) (string, error) {
		p := d.panel
		if p == nil || !p.bound || d.name == simulatorName {
			return "", errors.New("подключите USB-плоттер и запомните исходное положение")
		}
		s := p.s
		start := s.current
		if p.down || math.Abs(start[2]-p.origin.Work[2]) > .001 {
			return "", errors.New("для пробы нужна обычная поднятая высота. Проверьте ручку и заново запомните положение у упора")
		}
		d.checked = [32]byte{}
		if err := d.prepareMove(); err != nil {
			return "", err
		}
		target := start
		target[2] += lift
		if err := s.move(target, touchFeed); err != nil {
			return "", motionError(err)
		}
		pause := time.NewTimer(time.Second)
		defer pause.Stop()
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-pause.C:
		}
		if err := s.move(start, touchFeed); err != nil {
			return "", motionError(err)
		}
		if err := d.rememberPosition(); err != nil {
			return "", err
		}
		d.liftTrial = lift
		return "Ручка вернулась на исходную высоту. Подтвердите направление подъёма.", nil
	})
}

func (d *Service) SavePenLift(lift float64) error {
	return d.start("setup", func(ctx context.Context) (string, error) {
		p := d.panel
		if p == nil || !p.bound || d.liftTrial == 0 || lift != d.liftTrial {
			return "", errors.New("сначала выполните пробу подъёма")
		}
		if err := p.s.checkPosition(); err != nil {
			return "", motionError(err)
		}
		if d.volatile {
			clear(p.s.contacts)
			p.s.lift, p.s.trialDepth = lift, 0
			d.liftReady, d.liftTrial = true, 0
			return "Подъём подтверждён до отключения.", nil
		}
		base, err := penSettingFor(d.settingsPort)
		if err != nil {
			return "", err
		}
		if err := ctx.Err(); err != nil {
			return "", err
		}
		for _, face := range sheet.PaperFaces {
			setting := base.forFace(face)
			depth, err := setting.load()
			if err != nil || depth*lift > 0 {
				if err := setting.save(0); err != nil {
					return "", err
				}
			}
		}
		if err := p.s.liftSetting.save(lift); err != nil {
			return "", err
		}
		p.s.lift = lift
		d.liftReady, d.liftTrial = true, 0
		return "Подъём ручки сохранён.", nil
	})
}
