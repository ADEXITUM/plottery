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

// The measured and fitting workflows use the same validated circle.
// Fitting an empty holder requires a separate lift and a separate draw.
func (d *Service) PreparePaperContact(raw string) error {
	return d.contactTrial(raw, 0, "hover")
}

func (d *Service) ProbePaperContact(raw string, distance float64) error {
	if !(distance >= .1 && distance <= 10) {
		return errors.New("укажите ход до касания от 0,1 до 10 мм")
	}
	return d.contactTrial(raw, distance, "measured")
}

func (d *Service) FitPen(raw, step string) error {
	switch step {
	case "mount", "detach", "fitted":
		return d.contactTrial(raw, 0, step)
	}
	return errors.New("неизвестный этап установки ручки")
}

func (d *Service) contactTrial(raw string, distance float64, step string) error {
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
		Paper: probe.Paper, Clip: probe.Clip, InkTop: probe.InkTop, Home: &sheet.PagePark, Strokes: [][]sheet.Point{line}}
	if err := job.Validate(); err != nil {
		return err
	}

	phase := step
	if step == "measured" || step == "fitted" {
		phase = "contact"
	}
	return d.start(phase, func(_ context.Context) (string, error) {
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
		if !(math.Abs(lift) >= .1 && math.Abs(lift) <= 5) {
			return "", errors.New("для пробы нужен сохранённый подъём ручки")
		}
		run := d.Status().Run
		studio := s.contacts != nil
		fitting := step == "mount" || step == "detach" || step == "fitted"
		if p.fittingPen() && !fitting {
			return "", errors.New("повторите установку с пустым держателем")
		}
		if fitting && (!studio || s.candidate) {
			return "", errors.New("установка доступна для проверенной модели в студии")
		}
		if studio && step != "hover" && step != "mount" {
			previous, height := "hover", lift
			switch step {
			case "detach":
				previous, height = "mount", 0
			case "fitted":
				previous = "detach"
			}
			if s.probeStep != previous || s.probeRaw != raw || s.probeRun+1 != run ||
				p.down != (step == "detach") || !near(s.current, p.origin.Target(line[0], height)) {
				return "", errors.New("повторите подвод к метке этой стороны и проверьте положение ручки")
			}
		}
		// Studio measurement includes the lift. The standalone serial trial
		// still accepts travel from the reference level.
		if step == "measured" && studio {
			distance = math.Round((distance-math.Abs(lift))*1e6) / 1e6
			if distance < .1 {
				return "", errors.New("слишком мало места под ручкой. Проверьте крепление и заново настройте подъём")
			}
		}
		d.checked = [32]byte{}
		if err := d.prepareMove(); err != nil {
			return "", err
		}
		s.trialDepth, s.trialFace, s.trialReady = 0, "", false
		s.probeStep, s.probeRaw = "", ""
		delete(s.contacts, probe.Face)
		if step == "mount" {
			clear(s.contacts)
		}
		if step == "hover" || step == "mount" || !studio {
			if err := p.moveRaised(line[0]); err != nil {
				return "", motionError(err)
			}
			p.at, p.down = line[0], false
		}
		if step == "mount" || step == "detach" || step == "hover" {
			if step != "hover" {
				height := lift
				if step == "mount" {
					height = 0
				}
				if err := s.move(p.origin.Target(line[0], height), touchFeed); err != nil {
					return "", motionError(err)
				}
				p.down = step == "mount"
			}
			s.probeRaw, s.probeStep, s.probeRun = raw, step, run
			switch step {
			case "mount":
				return "Держатель остановился. Закрепите ручку без нажима.", nil
			case "detach":
				return "Проверьте отрыв ручки и просвет по пути возврата.", nil
			}
			return "Ручка над меткой. Проверьте зазор до черновика.", nil
		}
		// Fitted contact is exactly the installation height, with no preload.
		depth := -math.Copysign(distance, lift)
		writeFeed, zFeed := s.writeFeed, s.zFeed
		s.writeFeed, s.zFeed = touchFeed, touchFeed
		err := s.stream(s.planner().WritingPath(&job, p.origin, depth), nil)
		s.writeFeed, s.zFeed = writeFeed, zFeed
		if err != nil {
			return "", motionError(err)
		}
		if err := p.moveRaised(sheet.PagePark); err != nil {
			return "", motionError(err)
		}
		p.at, p.down = sheet.PagePark, false
		s.trialDepth, s.trialFace, s.trialReady = depth, probe.Face, true
		return "Ручка в парковке. Проверьте, замкнулся ли пробный кружок.", nil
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
		if s.candidate && (s.candidateLift != 0 || d.liftReady || math.Abs(lift) > 1) {
			return "", errors.New("для этой пробы допустим ход до 1 мм до проверки круга")
		}
		start := s.current
		if p.down || math.Abs(start[2]-p.origin.Work[2]) > .001 {
			return "", errors.New("для пробы проверьте высоту и заново запомните положение каретки")
		}
		d.checked = [32]byte{}
		if err := d.prepareMove(); err != nil {
			return "", err
		}
		target := start
		if p.origin.Grid == sheet.PagePark && s.contacts != nil {
			// At the mark the holder is already at travel height. Test down
			// and back, so repeated connections cannot ratchet Z upwards.
			target[2] -= lift
		} else {
			target[2] += lift
		}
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
		clear(p.s.contacts)
		if p.s.candidate {
			p.s.candidateLift, d.liftTrial = lift, 0
			return "Подъём подтверждён. Проверьте движение по кругу.", nil
		}
		if p.origin.Grid == sheet.PagePark && p.s.contacts != nil {
			p.origin.Work[2] = p.s.current[2] - lift
		}
		p.s.trialReady = false
		p.s.lift, p.s.trialDepth = lift, 0
		d.liftReady, d.liftTrial = true, 0
		return "Подъём подтверждён до отключения.", nil
	})
}
