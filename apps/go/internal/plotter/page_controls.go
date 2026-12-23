package plotter

import (
	"errors"
	"time"

	"plottery.local/agent/internal/motion"
)

// A delayed UI event must not control a subsequent run.
func (d *Service) SetPaused(run uint64, pause bool) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	if run != d.state.Run || !d.state.Busy || d.state.Phase != "print" || (d.state.Returning && !d.state.Spread.beforeRight() && !d.state.Paused) {
		return errors.New("эта печать уже недоступна")
	}
	if pause {
		if !d.state.Paused {
			d.state.PausePending = true
		}
		return nil
	}
	if !d.state.Paused || d.resume == nil {
		return errors.New("дождитесь подтверждения паузы")
	}
	close(d.resume)
	d.resume = nil
	return nil
}

func (d *Service) streamPage(path motion.Path) error {
	p := d.panel
	s := p.s
	d.mu.Lock()
	d.state.TotalMoves = len(path.Blocks)
	d.mu.Unlock()
	offset := 0
	progress := func(accepted, stroke int) {
		d.mu.Lock()
		d.state.AcceptedMoves = offset + accepted
		if stroke != 0 {
			d.state.Sent = stroke
		}
		d.mu.Unlock()
	}
	for {
		cut := 0
		err := s.streamSection(path, progress, func(next int) bool {
			d.mu.Lock()
			defer d.mu.Unlock()
			if !d.state.PausePending {
				return false
			}
			cut = next
			return true
		})
		if err != nil || cut == 0 {
			return err
		}
		// The last acknowledged block raised the pen and the controller is idle.
		last := p.job.Strokes[path.Blocks[cut-1].Stroke-1]
		p.at, p.down = last[len(last)-1], false
		if err := d.waitForResume(); err != nil {
			return err
		}
		offset += cut
		path.Blocks = path.Blocks[cut:]
	}
}

func (d *Service) waitForResume() error {
	s := d.panel.s
	ch := make(chan struct{})
	d.mu.Lock()
	if err := s.ctx.Err(); err != nil {
		d.mu.Unlock()
		return err
	}
	d.state.Paused, d.state.PausePending = true, false
	d.pausedAt = time.Now()
	d.resume = ch
	d.publishPosition()
	d.logLocked("Пауза. Подъём ручки подтверждён.")
	d.mu.Unlock()
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		resume := false
		select {
		case <-s.ctx.Done():
			return s.ctx.Err()
		case <-ticker.C:
		case <-ch:
			resume = true
		}
		st, err := s.status(time.Now().Add(2 * time.Second))
		if err != nil {
			return err
		}
		if st.State != "Idle" || st.Frame != "WPos" || !near(st.Pos, s.current) {
			return errors.New("во время паузы изменилась позиция каретки")
		}
		if resume {
			break
		}
	}
	d.mu.Lock()
	d.started = d.started.Add(time.Since(d.pausedAt))
	d.pausedAt = time.Time{}
	d.state.Paused = false
	d.logLocked("Продолжение печати со следующего штриха.")
	d.mu.Unlock()
	return s.ctx.Err()
}

func (d *Service) startReminderLocked() {
	cancel := make(chan struct{})
	d.reminderCancel = cancel
	d.state.Reminder = true
	play := d.notifyPageTurn
	go func() {
		ticker := time.NewTicker(12 * time.Second)
		defer ticker.Stop()
		for {
			play()
			select {
			case <-cancel:
				return
			case <-ticker.C:
			}
		}
	}()
}

func (d *Service) silenceLocked() {
	if d.reminderCancel != nil {
		close(d.reminderCancel)
		d.reminderCancel = nil
	}
	d.state.Reminder = false
}

func (d *Service) AcknowledgePage(run uint64) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if run == d.state.Run {
		d.silenceLocked()
	}
}
