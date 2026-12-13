// Package plotter owns the controller session, motion planning and operation lifecycle.
package plotter

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"sync"
	"time"
)

type Status struct {
	Port         string  `json:"port"`
	Phase        string  `json:"phase"`
	Message      string  `json:"message"`
	Busy         bool    `json:"busy"`
	Bound        bool    `json:"bound"`
	Down         bool    `json:"down"`
	Run          uint64  `json:"run"`
	Simulated    bool    `json:"simulated"`
	OperationLog string  `json:"operationLog"`
	Returning    bool    `json:"returning"`
	TurnPage     bool    `json:"turnPage"`
	Checked      bool    `json:"checked"`
	LiftReady    bool    `json:"liftReady"`
	LiftTrial    float64 `json:"liftTrial"`
	JobDigest    string  `json:"jobDigest"`
	X            float64 `json:"x"`
	Y            float64 `json:"y"`
	Page         int     `json:"page"`
	Pages        int     `json:"pages"`
	Face         string  `json:"face"`
	Sent         int     `json:"sent"`
	Strokes      int     `json:"strokes"`
}

type Service struct {
	mu      sync.Mutex // status and operation lifetime, never held during serial I/O
	state   Status
	cancel  context.CancelFunc
	done    chan struct{}
	closing bool

	wire           sync.Mutex // sole owner of the serial protocol, including idle polling
	port           io.ReadWriteCloser
	name           string
	settingsPort   string
	usbID          string
	identify       func(string) string
	panel          *manualPanel
	checked        [32]byte
	liftReady      bool
	liftTrial      float64
	open           func(string) (io.ReadWriteCloser, error)
	notifyPageTurn func()
}

// NewService owns a single port. The desktop adapter provides the OS notification.
func NewService(notifyPageTurn func()) *Service {
	return &Service{open: openPlotter, identify: usbIdentity, notifyPageTurn: notifyPageTurn}
}
func (d *Service) Status() Status { d.mu.Lock(); defer d.mu.Unlock(); return d.state }

func (d *Service) release() {
	if d.port != nil {
		_ = d.port.Close()
	}
	d.name, d.settingsPort, d.usbID, d.port, d.panel, d.checked = "", "", "", nil, nil, [32]byte{}
	d.liftReady, d.liftTrial = false, 0
}
func (d *Service) publishPosition() {
	d.state.Port = d.name
	p := d.panel
	d.state.Bound = p != nil && p.bound
	d.state.Down = p != nil && p.bound && p.down

	d.state.Checked = p != nil && d.checked != ([32]byte{})
	d.state.LiftReady, d.state.LiftTrial = d.liftReady, d.liftTrial
	d.state.X, d.state.Y = 0, 0
	if d.state.Bound {
		d.state.X, d.state.Y = p.at.X, p.at.Y
	}
}

// A request transfers ownership to the Go worker before returning to the WebView.
func (d *Service) start(phase string, work func(context.Context) (string, error)) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.closing || d.done != nil {
		return errors.New("плоттер уже выполняет команду")
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	d.cancel, d.done = cancel, done
	d.state.Run++
	d.state.Phase, d.state.Message, d.state.Busy = phase, "", true
	d.state.Returning = false
	d.state.TurnPage = false
	go func() {
		d.wire.Lock()
		defer d.wire.Unlock()
		if phase != "setup" {
			d.liftTrial = 0
		}
		if d.panel != nil {
			d.panel.s.ctx = ctx
		}
		message, err := work(ctx)
		d.mu.Lock()
		if ctx.Err() != nil || errors.Is(err, errPositionLost) {
			d.mu.Unlock()
			motion := isMovement(phase)
			interrupted := ctx.Err() != nil
			cleanCancel := interrupted && (err == nil || errors.Is(err, context.Canceled))
			if cleanCancel {
				err = nil
			}
			var kept bool
			if d.panel != nil && (motion || !interrupted) {
				frozen, haltErr := d.halt()
				if haltErr != nil {
					err = fmt.Errorf("остановка не подтверждена. Проверьте питание и кабель: %w", haltErr)
				} else if cleanCancel && motion && phase != "lift" && frozen != nil && d.panel.bound {
					kept = d.recoverStop(*frozen)
					if kept {
						err = d.rememberPosition()
					}
				}
			}
			d.checked = [32]byte{}
			if !kept {
				if motion && d.panel != nil && d.panel.bound && d.name != simulatorName {
					err = errors.Join(err, clearRestingPosition())
				}
				d.release()
			}
			d.mu.Lock()
			switch phase {
			case "print":
				d.state.Phase, message = "stopped", "Очередь печати очищена."
			case "park":
				d.state.Phase, message = "parkStopped", "Возврат в парковку остановлен."
			case "preview":
				d.state.Phase, message = "previewStopped", "Переезд к первому штриху остановлен."
			case "lift":
				d.state.Phase, message = "liftStopped", "Проба подъёма остановлена. Проверьте высоту ручки перед новой привязкой."
			case "contact":
				d.state.Phase, message = "contactStopped", "Проба касания остановлена."
			default:
				d.state.Phase, message = "cancelled", "Подключение закрыто."
			}
			if cleanCancel && motion && err == nil {
				if kept {
					message += " Следующая печать начнётся через парковку."
				} else {
					message += " Контроллер потерял отсчёт. Автовозврат недоступен."
				}
			}
		}
		if err != nil {
			d.state.Phase = "error"
			message = err.Error()
		}
		if d.panel != nil {
			d.panel.s.ctx = context.Background()
		}
		d.state.Busy, d.state.Returning, d.state.Message = false, false, message
		d.state.TurnPage = d.state.Phase == "print" && d.panel != nil && d.panel.job.NeedsPageTurn()
		d.logLocked(message)
		d.publishPosition()
		if d.state.TurnPage && d.notifyPageTurn != nil {
			go d.notifyPageTurn()
		}
		d.cancel, d.done = nil, nil
		cancel()
		close(done)
		d.mu.Unlock()
	}()
	return nil
}

// Use a bounded, readable history of confirmed events; status snapshots may skip quick operations.
func (d *Service) logLocked(message string) {
	if message == "" {
		return
	}
	entry := time.Now().Format("15:04:05") + "  " + message
	log := entry
	if d.state.OperationLog != "" {
		log = d.state.OperationLog + "\n" + entry
	}
	if strings.Count(log, "\n") >= 50 {
		log = log[strings.IndexByte(log, '\n')+1:]
	}
	d.state.OperationLog = log
}
