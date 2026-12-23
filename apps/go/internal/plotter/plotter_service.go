// Package plotter owns the controller session, motion planning and operation lifecycle.
package plotter

import (
	"context"
	"errors"
	"io"
	"strings"
	"sync"
	"time"
)

type Status struct {
	Spread         SpreadStatus `json:"spread"`
	Port           string       `json:"port"`
	Phase          string       `json:"phase"`
	Message        string       `json:"message"`
	Busy           bool         `json:"busy"`
	Bound          bool         `json:"bound"`
	Down           bool         `json:"down"`
	Run            uint64       `json:"run"`
	Simulated      bool         `json:"simulated"`
	OperationLog   string       `json:"operationLog"`
	Returning      bool         `json:"returning"`
	TurnPage       bool         `json:"turnPage"`
	Checked        bool         `json:"checked"`
	Candidate      bool         `json:"candidate"`
	CircleReady    bool         `json:"circleReady"`
	CircleDone     bool         `json:"circleDone"`
	LiftReady      bool         `json:"liftReady"`
	LiftMM         float64      `json:"liftMm"` // signed relative to the bound Z
	LiftTrial      float64      `json:"liftTrial"`
	JobDigest      string       `json:"jobDigest"`
	X              float64      `json:"x"`
	Y              float64      `json:"y"`
	Page           int          `json:"page"`
	Pages          int          `json:"pages"`
	SinglePage     bool         `json:"singlePage"`
	Face           string       `json:"face"`
	PausePending   bool         `json:"pausePending"`
	Paused         bool         `json:"paused"`
	ElapsedSeconds int          `json:"elapsedSeconds"`
	Reminder       bool         `json:"reminder"`
	Sent           int          `json:"sent"`
	Strokes        int          `json:"strokes"`
	AcceptedMoves  int          `json:"acceptedMoves"`
	TotalMoves     int          `json:"totalMoves"`
}

type Service struct {
	mu             sync.Mutex // status and operation lifetime, never held during serial I/O
	state          Status
	cancel         context.CancelFunc
	done           chan struct{}
	closing        bool
	resume         chan struct{}
	started        time.Time
	pausedAt       time.Time
	reminderCancel chan struct{}

	wire           sync.Mutex // sole owner of the serial protocol, including idle polling
	port           io.ReadWriteCloser
	name           string
	panel          *manualPanel
	checked        [32]byte
	liftReady      bool
	liftTrial      float64
	open           func(string) (io.ReadWriteCloser, error)
	notifyPageTurn func()
}

func (d *Service) Status() Status {
	d.mu.Lock()
	defer d.mu.Unlock()
	s := d.state
	if !d.started.IsZero() {
		end := time.Now()
		if !d.pausedAt.IsZero() {
			end = d.pausedAt
		}
		s.ElapsedSeconds = int(end.Sub(d.started) / time.Second)
	}
	return s
}

func (d *Service) release() {
	if d.port != nil {
		_ = d.port.Close()
	}
	d.name, d.port, d.panel, d.checked = "", nil, nil, [32]byte{}
	d.liftReady, d.liftTrial = false, 0
}
func (d *Service) publishPosition() {
	d.state.Port = d.name
	p := d.panel
	d.state.Candidate = p != nil && p.s.candidate
	d.state.CircleReady = d.state.Candidate && p.s.candidateLift != 0
	d.state.CircleDone = d.state.Candidate && p.s.circleDone
	d.state.Bound = p != nil && p.bound
	d.state.Down = p != nil && p.bound && p.down

	d.state.Checked = p != nil && d.checked != ([32]byte{})
	d.state.LiftReady, d.state.LiftTrial = d.liftReady, d.liftTrial
	d.state.LiftMM = 0
	if d.state.Bound && d.liftReady {
		d.state.LiftMM = p.s.lift
	}
	d.state.X, d.state.Y = 0, 0
	if d.state.Bound {
		d.state.X, d.state.Y = p.at.X, p.at.Y
	}
}

// A request transfers ownership to the Go worker before returning to the caller.
func (d *Service) start(phase string, work func(context.Context) (string, error)) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.closing || d.done != nil {
		return errors.New("плоттер уже выполняет команду")
	}
	ctx, cancel := context.WithCancel(context.Background())
	d.cancel, d.done = cancel, make(chan struct{})
	d.silenceLocked()
	d.state.Run++
	d.state.Spread = SpreadStatus{}
	d.state.ElapsedSeconds = 0
	if phase == "print" {
		d.state.Sent, d.state.Strokes = 0, 0
		d.state.AcceptedMoves, d.state.TotalMoves = 0, 0
		d.started = time.Now()
	}
	d.state.Phase, d.state.Message, d.state.Busy = phase, "", true
	d.state.Returning = false
	d.state.TurnPage = false

	go d.execute(ctx, phase, work)
	return nil
}

func (d *Service) execute(ctx context.Context, phase string, work func(context.Context) (string, error)) {
	d.wire.Lock()
	defer d.wire.Unlock()
	if phase != "setup" {
		d.liftTrial = 0
	}
	if d.panel != nil {
		d.panel.s.ctx = ctx
	}
	message, err := work(ctx)

	// Decide between a successful completion and a concurrent Stop under mu.
	d.mu.Lock()
	if ctx.Err() != nil || errors.Is(err, errPositionLost) {
		d.mu.Unlock()
		var state string
		state, message, err = d.interruptedResult(phase, ctx.Err() != nil, err)
		d.mu.Lock()
		d.state.Phase = state
	}
	d.finishLocked(message, err)
	d.mu.Unlock()
}

// Publish one terminal snapshot before allowing the next operation to start.
func (d *Service) finishLocked(message string, err error) {
	if err != nil {
		d.state.Phase = "error"
		message = err.Error()
	}
	if d.panel != nil {
		d.panel.s.ctx = context.Background()
	}
	if !d.started.IsZero() {
		end := time.Now()
		if !d.pausedAt.IsZero() {
			end = d.pausedAt
		}
		d.state.ElapsedSeconds = int(end.Sub(d.started) / time.Second)
		d.started, d.pausedAt = time.Time{}, time.Time{}
	}
	d.state.PausePending, d.state.Paused = false, false
	d.resume = nil
	d.state.Busy, d.state.Returning, d.state.Message = false, false, message
	d.state.TurnPage = d.state.Phase == "print" && d.panel != nil && d.panel.job.NeedsPageTurn()
	d.logLocked(message)
	d.publishPosition()
	if d.state.Phase == "print" && d.notifyPageTurn != nil {
		d.startReminderLocked()
	}

	d.cancel()
	close(d.done)
	d.cancel, d.done = nil, nil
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
