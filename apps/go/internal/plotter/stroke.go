package plotter

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/motion"
)

// Speeds of the BtWriter Z axis in Pero's SheetJob and touch test.
const penFeed = 600
const touchFeed = 200

// Refill the RX window on each acknowledgement. Never wait for Idle with
// the pen down. G4 P0 synchronizes the planner only after the raised return.
func (s *sheetSession) stream(path motion.Path, progress func(int)) error {
	return s.streamSection(path, progress, nil)
}

// Only cut the feed immediately after a queued lift. The same synchronization
// and position checks apply to a pause as to the end of the complete path.
func (s *sheetSession) streamSection(path motion.Path, progress func(int), cut func(int) bool) (err error) {
	if len(path.Blocks) == 0 {
		return s.ctx.Err()
	}
	blocks := append(path.Blocks, motion.Block{Line: "G4 P0\n", Target: path.Last})
	next, acked, used, segment := 0, 0, 0, 0
	defer func() {
		if err != nil {
			if s.ctx.Err() != nil && errors.Is(err, s.ctx.Err()) {
				s.cancelledMoves = blocks[:next]
			}
			_ = grbl.Send(s.port, "!")
		}
	}()

	const window = 96
	nextPoll, lastProgress := time.Now(), time.Now()
	var reportDue time.Time
	finalPoll := false
	lastPos := s.current
	for {
		if err := s.ctx.Err(); err != nil {
			return err
		}
		for next < len(blocks) && used+len(blocks[next].Line) <= window {
			if err := s.ctx.Err(); err != nil {
				return err
			}
			if err := grbl.Send(s.port, blocks[next].Line); err != nil {
				return err
			}
			used += len(blocks[next].Line)
			next++
			if cut != nil && next < len(path.Blocks) && blocks[next-1].Stroke > 0 && cut(next) {
				path.Last = blocks[next-1].Target
				blocks = append(blocks[:next:next], motion.Block{Line: "G4 P0\n", Target: path.Last})
			}
		}
		now := time.Now()
		if now.Sub(lastProgress) > 4*time.Second {
			return errors.New("нет движения или подтверждения команд плоттера")
		}
		if !reportDue.IsZero() && !now.Before(reportDue) {
			return errors.New("нет ответа на запрос состояния плоттера")
		}
		if reportDue.IsZero() && !now.Before(nextPoll) {
			finalPoll = acked == len(blocks)
			if err := grbl.Send(s.port, "?"); err != nil {
				return err
			}
			reportDue = now.Add(2 * time.Second)
		}
		until := reportDue
		if until.IsZero() {
			until = nextPoll
		}
		line, err := s.line(until)
		if errors.Is(err, os.ErrDeadlineExceeded) && reportDue.IsZero() {
			continue
		}
		if err != nil {
			return err
		}
		if line == "ok" && acked < next {
			b := blocks[acked]
			used -= len(b.Line)
			acked++
			lastProgress = time.Now()
			if b.Stroke != 0 && progress != nil {
				progress(b.Stroke)
			}
			if acked == len(blocks) && reportDue.IsZero() {
				nextPoll = time.Now()
			}
			continue
		}
		if reportDue.IsZero() || !strings.HasPrefix(line, "<") {
			return fmt.Errorf("неожиданный ответ плоттера: %q", line)
		}
		st, err := grbl.ParseStatus(line, s.expectedPins)
		if err != nil {
			return err
		}
		segment, err = motion.CheckStatus(st, s.current, blocks[:next], segment)
		if err != nil {
			return err
		}
		if st.Pos != lastPos {
			lastProgress, lastPos = time.Now(), st.Pos
		}
		if finalPoll && st.State == "Idle" && near(st.Pos, path.Last) {
			s.current = path.Last
			return nil
		}
		reportDue = time.Time{}
		nextPoll = time.Now().Add(150 * time.Millisecond)
		if !finalPoll && acked == len(blocks) {
			nextPoll = time.Now()
		}
	}
}
