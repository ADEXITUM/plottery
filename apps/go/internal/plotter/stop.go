package plotter

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

var errPositionLost = errors.New("положение ручки не подтверждено")

func motionError(err error) error {
	if err == nil {
		return nil
	}
	var short *grbl.ShortWrite
	if errors.As(err, &short) {
		return fmt.Errorf("%w. Передача прервана (%w). Дождитесь остановки. Проверьте кабель и питание, подключитесь заново и подтвердите положение каретки. Повтор начнётся с начала страницы", errPositionLost, err)
	}
	return fmt.Errorf("%w. Проверьте плоттер и подключитесь заново: %w", errPositionLost, err)
}

// A hold alone leaves queued G1 blocks resumable. After deceleration flush the
// planner with a GRBL soft reset. Never unlock, resume or attempt a blind return.
func (d *Service) halt() (*grbl.Position, error) {
	if err := grbl.Send(d.port, "!"); err != nil {
		return nil, err
	}
	end := time.Now().Add(3 * time.Second)
	seenIdle := false
	trustReference := true
	for time.Now().Before(end) {
		if err := grbl.Send(d.port, "?"); err != nil {
			return nil, err
		}
		until := minTime(end, time.Now().Add(180*time.Millisecond))
		for time.Now().Before(until) {
			line, err := d.panel.s.reader.Next(until)
			if errors.Is(err, os.ErrDeadlineExceeded) {
				break
			}
			if err != nil {
				return nil, err
			}
			if strings.Contains(line, "POWERON_RESET") || strings.HasPrefix(line, "Grbl ") || strings.HasPrefix(line, "ALARM:") || strings.HasPrefix(line, "error:") || strings.HasPrefix(line, "[MSG:Grbl_") {
				trustReference = false
			}
			var frozen *grbl.Position
			if strings.HasPrefix(line, "<") {
				st, e := grbl.ParseStatus(line, d.panel.s.expectedPins)
				if e != nil || st.Frame != "WPos" || (st.State != "Idle" && st.State != "Hold:0" && st.State != "Hold:1" && st.State != "Run") {
					trustReference = false
				} else if trustReference && (st.State == "Hold:0" || st.State == "Idle") {
					frozen = &st.Pos
				}
			}
			idle := strings.HasPrefix(line, "<Idle|")
			if idle && !seenIdle {
				// One status query from the stream may still be in flight.
				// Confirm Idle again after the hold before resetting the planner.
				seenIdle = true
				break
			}
			if strings.HasPrefix(line, "<Hold:0|") || idle || strings.HasPrefix(line, "<Alarm|") {
				if err = grbl.Send(d.port, "\x18"); err != nil {
					return nil, err
				}
				until = time.Now().Add(3 * time.Second)
				for time.Now().Before(until) {
					line, err = d.panel.s.reader.Next(until)
					if err != nil {
						return nil, err
					}
					if strings.Contains(line, "POWERON_RESET") {
						return nil, nil
					}
					if strings.HasPrefix(line, "Grbl ") {
						return frozen, nil
					}
				}
				return nil, errors.New("нет подтверждения сброса очереди")
			}
			if strings.HasPrefix(line, "<") {
				seenIdle = false
			}
		}
	}
	return nil, errors.New("нет подтверждения остановки")
}

// Keep the physical reference only across our own acknowledged soft reset on
// the still-open port. Stop itself never issues a movement.
func (d *Service) recoverStop(frozen grbl.Position) bool {
	p := d.panel
	s := p.s
	moves := s.cancelledMoves
	s.cancelledMoves = nil
	if len(moves) > 0 {
		_, err := motion.CheckStatus(grbl.Status{State: "Idle", Frame: "WPos", Pos: frozen}, s.current, moves, 0)
		if err != nil {
			return false
		}
	} else if !near(frozen, s.current) {
		return false
	}
	s.ctx = context.Background()
	st, err := s.status(time.Now().Add(2 * time.Second))
	if err != nil || st.State != "Idle" || st.Frame != "WPos" || !near(st.Pos, frozen) {
		return false
	}
	p.adoptPosition(st.Pos)
	return true
}

func (p *manualPanel) adoptPosition(pos grbl.Position) {
	p.s.current = pos
	p.at = sheet.Point{X: p.origin.Grid.X + pos[0] - p.origin.Work[0], Y: p.origin.Grid.Y + pos[1] - p.origin.Work[1]}
	p.down = (pos[2]-p.origin.Work[2])*p.s.lift <= 0
}

func (d *Service) stop() <-chan struct{} {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.cancel != nil {
		d.state.Phase = "stopping"
		d.cancel()
	}
	return d.done
}

func isMovement(phase string) bool {
	return phase == "align" || phase == "circle" || phase == "preview" || phase == "print" || phase == "park" || phase == "lift" || phase == "contact" || phase == "hover" || phase == "mount" || phase == "detach"
}

func (d *Service) StopMotion() {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.cancel != nil && isMovement(d.state.Phase) {
		d.state.Phase = "stopping"
		d.cancel()
	}
}

// interruptedResult runs with wire held and mu released. A stop must not
// block status readers while the controller decelerates and resets.
func (d *Service) interruptedResult(phase string, interrupted bool, err error) (string, string, error) {
	motion := isMovement(phase)
	cleanCancel := interrupted && (err == nil || errors.Is(err, context.Canceled))
	if cleanCancel {
		err = nil
	}
	var kept bool
	if d.panel != nil && (motion || !interrupted) {
		frozen, haltErr := d.halt()
		if haltErr != nil {
			err = errors.Join(fmt.Errorf("остановка не подтверждена. Проверьте питание и кабель: %w", haltErr), err)
		} else if cleanCancel && motion && phase != "lift" && phase != "circle" && phase != "mount" && phase != "detach" && frozen != nil && d.panel.bound {
			kept = d.recoverStop(*frozen)
		}
	}
	d.checked = [32]byte{}
	if d.panel != nil {
		d.panel.s.probeRaw, d.panel.s.probeStep, d.panel.s.trialReady = "", "", false
		d.panel.s.trialDepth = 0
	}
	if !kept {
		d.release()
	}

	state, message := stoppedState(phase)
	if cleanCancel && motion && err == nil {
		if kept {
			message += " Следующая печать начнётся через парковку."
		} else {
			message += " Контроллер потерял отсчёт. Автовозврат недоступен."
		}
	}

	return state, message, err
}

func stoppedState(phase string) (string, string) {
	switch phase {
	case "print":
		return "stopped", "Очередь печати очищена."
	case "park":
		return "parkStopped", "Возврат в парковку остановлен."
	case "preview":
		return "previewStopped", "Переезд к первому штриху остановлен."
	case "align":
		return "parkStopped", "Подвод к метке остановлен. Проверьте положение и подключитесь заново."
	case "circle":
		return "circleStopped", "Проба круга остановлена. Подключитесь заново."
	case "lift":
		return "liftStopped", "Проба подъёма остановлена. Проверьте высоту ручки перед новой привязкой."
	case "contact":
		return "contactStopped", "Проба касания остановлена."
	case "mount", "detach":
		return "contactStopped", "Установка остановлена. Снимите ручку после полной остановки и проверьте положение."
	case "hover":
		return "contactStopped", "Подвод к метке остановлен."
	default:
		return "cancelled", "Подключение закрыто."
	}
}
