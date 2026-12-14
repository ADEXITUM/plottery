package plotter

import (
	"context"
	"encoding/json"
	"errors"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

func (d *Service) Manual(raw string) error {
	var req manualRequest
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return err
	}
	switch req.Action {
	case "bind":
		if req.X != nil || req.Y != nil || (req.Corner != "" && req.Corner != "TR") {
			return errors.New("исходное положение задаётся у верхнего правого упора")
		}
	case "pen", "close", "forget":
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
		if req.Action == "pen" {
			if p.s.contacts == nil {
				return "", errors.New("нужен USB-плоттер")
			}
			clear(p.s.contacts)
			p.s.trialDepth = 0
			return "Касания сброшены для всех сторон. Проверьте след новой ручки.", nil
		}
		if req.Action == "forget" {
			if d.name == simulatorName {
				return "", errors.New("у симулятора задана собственная система координат")
			}
			p.bound, p.down = false, false
			return "Сохранённый отсчёт сброшен.", nil
		}
		if p.bound {
			return "", errors.New("положение ручки уже известно")
		}
		if err := p.s.checkPosition(); err != nil {
			return "", motionError(err)
		}
		p.bindAt(sheet.UpperRightStop, true)
		return "Положение у верхнего правого упора сохранено.", nil
	})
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
	path.Move(grbl.Position{s.current[0], s.current[1], target[2]}, s.zFeed)
	path.Move(target, s.travelFeed)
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
