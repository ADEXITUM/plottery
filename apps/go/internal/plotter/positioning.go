package plotter

import (
	"context"
	"encoding/json"
	"errors"

	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

func (d *Service) Manual(raw string) error {
	var req manualRequest
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return err
	}
	switch req.Action {
	case "bind", "bindPark":
		if req.X != nil || req.Y != nil || (req.Corner != "" && (req.Action == "bindPark" || req.Corner != "TR")) {
			return errors.New("выберите метку возврата или правый верхний упор без произвольных координат")
		}
	case "circle":
		return d.testCircle()
	case "pen", "close", "forget", "confirmCircle":
	default:
		return errors.New("неизвестная команда плоттера")
	}
	return d.start("manual", func(ctx context.Context) (string, error) {
		p := d.panel
		if p == nil {
			return "", errors.New("сначала подключите плоттер")
		}
		d.checked = [32]byte{}
		if req.Action == "close" {
			d.mu.Lock()
			d.state.Page, d.state.Pages, d.state.Sent, d.state.Strokes = 0, 0, 0, 0
			d.state.JobDigest, d.state.Face = "", ""
			d.mu.Unlock()
			d.release()
			return "Плоттер отключён.", nil
		}
		if req.Action == "confirmCircle" {
			if !p.bound || !p.s.candidate || !p.s.circleDone || p.s.candidateLift == 0 {
				return "", errors.New("сначала проверьте круг")
			}
			if err := d.prepareMove(); err != nil {
				return "", err
			}
			p.s.lift, p.s.candidateLift, d.liftReady = p.s.candidateLift, 0, true
			return "Обе пробы подтверждены до отключения.", nil
		}
		if req.Action == "pen" {
			if p.s.contacts == nil {
				return "", errors.New("нужен USB-плоттер")
			}
			clear(p.s.contacts)
			p.s.trialReady, p.s.trialDepth = false, 0
			return "Касания сброшены для всех сторон. Проверьте след новой ручки.", nil
		}
		if req.Action == "forget" {
			if d.name == simulatorName {
				return "", errors.New("у симулятора задана собственная система координат")
			}
			// Rebinding replaces the Z datum too, even on known firmware.
			p.s.candidateLift, p.s.lift, p.s.circleDone, d.liftReady = 0, 0, false, false
			clear(p.s.contacts)
			p.s.trialReady, p.s.trialDepth, p.s.trialFace = false, 0, ""
			p.s.probeStep, p.s.markApproached = "", false
			p.bound, p.down = false, false
			return "Положение, подъём и касания всех сторон сброшены. Подтвердите исходное положение заново.", nil
		}
		if p.bound {
			return "", errors.New("положение ручки уже известно")
		}
		if err := p.s.checkPosition(); err != nil {
			return "", motionError(err)
		}
		if req.Action == "bindPark" {
			if p.s.contacts == nil || p.s.candidate || !p.s.corners.inside(sheet.PagePark) {
				return "", errors.New("привязка по метке недоступна для этого устройства")
			}
			p.bindAt(sheet.PagePark, false)
			return "Начальная метка сохранена. После печати ручка вернётся сюда.", nil
		}
		if p.s.markApproached {
			return "", errors.New("после подвода подтвердите метку на сетке")
		}
		p.bindAt(sheet.UpperRightStop, true)
		return "Положение у верхнего правого упора сохранено.", nil
	})
}

// ApproachMark is a one-way, constant-Z aid to sighting the grid mark.
// This does not bind any coordinates. Never seek a mechanical stop by motor.
func (d *Service) ApproachMark(clip sheet.Clip) error {
	if err := clip.Validate(); err != nil {
		return err
	}
	return d.start("align", func(ctx context.Context) (string, error) {
		p := d.panel
		if p == nil || p.bound || p.s.contacts == nil || p.s.candidate || p.s.markApproached {
			return "", errors.New("подвод доступен один раз от правого верхнего упора до привязки")
		}
		s := p.s
		if !clip.Allows(sheet.PagePark) || !s.corners.inside(sheet.PagePark) ||
			cornerEntry(clip, sheet.UpperRightStop) != nil || clip.Edge == "top" || clip.Edge == "right" {
			return "", errors.New("уберите препятствия и проверьте настройки зажима")
		}
		if err := d.prepareMove(); err != nil {
			return "", err
		}
		target := s.current
		target[0] += sheet.PagePark.X - sheet.UpperRightStop.X
		target[1] += sheet.Bed.MarkTravelDown
		s.markApproached = true
		if err := s.move(target, 180); err != nil {
			return "", motionError(err)
		}
		return "Сверьте поднятый кончик с пересечением между рядами 3 и 4.", nil
	})
}

func (p *manualPanel) fittingPen() bool {
	return p.s.probeStep == "mount" || p.s.probeStep == "detach"
}

func (p *manualPanel) departure(clip sheet.Clip) error {
	if clip.Allows(p.at) {
		return nil
	}
	if p.fromCorner && p.at == p.origin.Grid {
		return cornerEntry(clip, p.at)
	}
	return errors.New("текущее положение перекрывает зажим")
}

func (d *Service) prepareMove() error {
	return motionError(d.panel.s.checkPosition())
}

// A positioning command stays at transport clearance at its destination.
// Its only possible segments are a vertical lift followed by an XY traverse.
func (p *manualPanel) moveRaised(at sheet.Point) error {
	s := p.s
	target := p.origin.Target(at, s.lift)
	path := motion.Path{Last: s.current}
	s.planner().MoveRaised(&path, target)
	return s.stream(path, nil)
}

func (d *Service) Park(clip sheet.Clip) error {
	if err := clip.Validate(); err != nil {
		return err
	}
	return d.start("park", func(ctx context.Context) (string, error) {
		p := d.panel
		if p == nil || !p.bound {
			return "", errors.New("положение ручки на столе неизвестно. Автопоиск верхнего правого упора на этой плате отключён")
		}
		if p.fittingPen() {
			return "", errors.New("сначала завершите установку ручки и проверьте отрыв")
		}
		if !clip.Allows(sheet.PagePark) || !p.s.corners.inside(sheet.PagePark) {
			return "", errors.New("парковка вверху справа перекрыта зажимом или находится за пределами хода")
		}
		if err := p.departure(clip); err != nil {
			return "", err
		}
		if d.name == simulatorName {
			p.s.lift = -1
		} else if !d.liftReady || p.s.lift == 0 {
			return "", errors.New("сначала подтвердите подъём")
		}
		d.checked = [32]byte{}
		if err := d.prepareMove(); err != nil {
			return "", err
		}
		if err := p.moveRaised(sheet.PagePark); err != nil {
			return "", motionError(err)
		}
		p.at, p.down = sheet.PagePark, false
		return "Ручка поднята в парковке X200 Y30.", nil
	})
}
