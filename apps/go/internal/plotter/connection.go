package plotter

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

func (d *Service) Connect(name, settingsPort string) error {
	if d.browser && name != simulatorName {
		return errors.New("нужно подтвердить ход плоттера")
	}
	return d.connectWithLimits(name, settingsPort, cornerProfile{})
}

func (d *Service) connectWithLimits(name, settingsPort string, limits cornerProfile) error {
	if settingsPort == "" {
		settingsPort = name
	} else if !savedPortName(settingsPort) || name == simulatorName {
		return errors.New("выберите порт с сохранёнными настройками плоттера")
	}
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
		s, err := bindSheet(ctx, port)
		if err != nil {
			port.Close()
			return "", err
		}
		if name != simulatorName && !d.volatile {
			s.corners, _, err = loadCorners(settingsPort)
			if err == nil {
				s.penSetting, err = penSettingFor(settingsPort)
			}
			if err != nil {
				port.Close()
				return "", err
			}
			s.liftSetting = penSetting(strings.TrimSuffix(string(s.penSetting), ".depth-mm") + ".lift-mm")
		} else {
			s.corners = cornerProfile{sheet.Bed.TipRight - sheet.Bed.TipLeft, sheet.Bed.TipBottom - sheet.Bed.TipTop}
		}
		d.name, d.settingsPort, d.port, d.panel = name, settingsPort, port, &manualPanel{s: s}
		if d.browser && name != simulatorName {
			s.corners = limits
			s.contacts = make(map[string]float64)
		}
		if d.volatile && name != simulatorName {
			return "BtWriter отвечает. Отсчёт нужно подтвердить вручную.", nil
		}
		if name == simulatorName {
			// The simulated machine has a defined absolute frame, independent of its starting position.
			d.liftReady = true
			d.panel.bound = true
			d.panel.origin = motion.Origin{Grid: sheet.DesktopPark}
			d.panel.adoptPosition(s.current)
			return fmt.Sprintf("Виртуальный контроллер ответил. Положение X%g Y%g.", d.panel.at.X, d.panel.at.Y), nil
		}
		lift, liftErr := s.liftSetting.load()
		d.liftReady = liftErr == nil && lift != 0 && math.Abs(lift) <= 5
		if d.identify != nil {
			d.usbID = d.identify(name)
		}
		restored, err := d.restorePosition()
		if err != nil {
			d.release()
			return "", fmt.Errorf("чтение сохранённого положения: %w", err)
		}
		if restored {
			return "Плоттер подключён. Отсчёт стола восстановлен.", nil
		}
		return "Нет подтверждённой исходной точки.", nil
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
				if d.name != simulatorName && errors.Is(err, errReportedPositionChanged) {
					if e := d.invalidatePosition(); e != nil {
						err = errors.Join(err, e)
					}
				}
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
