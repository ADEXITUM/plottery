package plotter

import (
	"context"
	"errors"
	"fmt"
	"time"

	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

func (d *Service) ConnectSimulator() error {
	return d.connectWithLimits(simulatorName, cornerProfile{})
}

func (d *Service) connectWithLimits(name string, limits cornerProfile) error {
	return d.start("connect", func(ctx context.Context) (string, error) {
		if d.port != nil {
			return "", errors.New("сначала отключите текущий плоттер")
		}
		d.mu.Lock()
		d.state = Status{Run: d.state.Run, Phase: "connect", Busy: true, Simulated: name == simulatorName}
		d.mu.Unlock()
		port, err := d.open(name)
		if err != nil {
			return "", err
		}
		s, err := identifySheet(ctx, port, name == "Web Serial")
		if err != nil {
			port.Close()
			return "", err
		}
		d.name, d.port, d.panel = name, port, &manualPanel{s: s}
		s.corners = cornerProfile{sheet.Bed.TipRight - sheet.Bed.TipLeft, sheet.Bed.TipBottom - sheet.Bed.TipTop}
		if name != simulatorName {
			if limits.valid() {
				if !s.candidate {
					// The measured stop is above the conservative ink limit.
					// Reserve that extra travel even for a custom short bed.
					limits.Height -= max(0, sheet.Bed.MarkTravelDown-(sheet.PagePark.Y-sheet.Bed.TipTop))
					if !limits.valid() || !limits.inside(sheet.PagePark) {
						d.release()
						return "", errors.New("ход каретки недостаточен для метки возврата")
					}
				}
				s.corners = limits
				s.contacts = make(map[string]float64)
			}
			return "Плоттер отвечает. Подтвердите положение ручки.", nil
		}
		// The simulated machine has a defined absolute frame, independent of its starting position.
		d.liftReady = true
		d.panel.bound = true
		d.panel.origin = motion.Origin{Grid: sheet.PagePark}
		d.panel.adoptPosition(s.current)
		return fmt.Sprintf("Виртуальный контроллер ответил. Положение X%g Y%g.", d.panel.at.X, d.panel.at.Y), nil
	})
}

func (d *Service) Monitor(ctx context.Context) {
	t := time.NewTicker(time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		if !d.wire.TryLock() {
			continue
		}
		if d.panel != nil {
			if err := d.panel.s.checkPosition(); err != nil {
				d.release()
				d.mu.Lock()
				d.state.Message, d.state.Phase = "Связь или привязка потеряна. Положение ручки неизвестно. Проверьте кабель и подключитесь заново. "+err.Error(), "error"
				d.logLocked(d.state.Message)
				d.publishPosition()
				d.mu.Unlock()
			}
		}
		d.wire.Unlock()
	}
}
