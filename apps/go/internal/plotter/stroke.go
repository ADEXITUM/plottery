package plotter

import (
	"plottery.local/agent/internal/grbl"

	"plottery.local/agent/internal/sheet"

	"errors"
	"fmt"
	"math"
	"os"
	"strconv"
	"strings"
	"time"
)

// Speeds of the BtWriter Z axis in Pero's SheetJob and touch test.
const penFeed = 600
const touchFeed = 200

type sheetBlock struct {
	line   string
	target grbl.Position
	stroke int // completed by this block, for reporting queue progress
}

type sheetPath struct {
	blocks []sheetBlock
	last   grbl.Position
	feed   int
}

func (p *sheetPath) move(target grbl.Position, speed int) {
	var cmd strings.Builder
	if len(p.blocks) == 0 {
		cmd.WriteString("G21 G90 G94 G1")
	} else {
		cmd.WriteString("G1")
	}
	for i := range target {
		target[i] = math.Round(target[i]*1000) / 1000
		if target[i] != p.last[i] {
			cmd.WriteByte(' ')
			cmd.WriteByte("XYZ"[i])
			cmd.WriteString(strconv.FormatFloat(target[i], 'f', -1, 64))
		}
	}
	if target == p.last {
		return
	}
	if speed != p.feed {
		fmt.Fprintf(&cmd, " F%d", speed)
	}
	cmd.WriteByte('\n')
	p.blocks = append(p.blocks, sheetBlock{line: cmd.String(), target: target})
	p.last, p.feed = target, speed
}

// Check only segments that have already been sent, in traversal order.
// A status report can skip any number of short segments, including a lift.
func checkSheetStatus(st grbl.Status, start grbl.Position, sent []sheetBlock, first int) (int, error) {
	if st.Frame != "WPos" || st.State != "Idle" && st.State != "Run" {
		return first, fmt.Errorf("движение прервано: %s %s", st.State, st.Frame)
	}
	if first > 0 {
		start = sent[first-1].target
	}
	for i := first; i < len(sent); i++ {
		end := sent[i].target
		if onSheetSegment(st.Pos, start, end) {
			return i, nil
		}
		start = end
	}
	return first, fmt.Errorf("WPos %v вне переданной траектории", st.Pos)
}

func onSheetSegment(pos, start, end grbl.Position) bool {
	minT, maxT := 0., 1.
	for axis, v := range pos {
		// The same fraction of the move must fit all three axis readings.
		delta := end[axis] - start[axis]
		if delta == 0 {
			if math.Abs(v-start[axis]) > sheet.Tolerance {
				return false
			}
			continue
		}
		t := (v - start[axis]) / delta
		dt := sheet.Tolerance / math.Abs(delta)
		minT = math.Max(minT, t-dt)
		maxT = math.Min(maxT, t+dt)
	}
	return minT <= maxT
}

// Refill the RX window on each acknowledgement. Never wait for Idle with
// the pen down. G4 P0 synchronizes the planner only after the raised return.
func (s *sheetSession) stream(path sheetPath, progress func(int)) (err error) {
	if len(path.blocks) == 0 {
		return s.ctx.Err()
	}
	blocks := append(path.blocks, sheetBlock{line: "G4 P0\n", target: path.last})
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
		for next < len(blocks) && used+len(blocks[next].line) <= window {
			if err := s.ctx.Err(); err != nil {
				return err
			}
			if err := grbl.Send(s.port, blocks[next].line); err != nil {
				return err
			}
			used += len(blocks[next].line)
			next++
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
			used -= len(b.line)
			acked++
			lastProgress = time.Now()
			if b.stroke != 0 && progress != nil {
				progress(b.stroke)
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
		segment, err = checkSheetStatus(st, s.current, blocks[:next], segment)
		if err != nil {
			return err
		}
		if st.Pos != lastPos {
			lastProgress, lastPos = time.Now(), st.Pos
		}
		if finalPoll && st.State == "Idle" && near(st.Pos, path.last) {
			s.current = path.last
			return nil
		}
		reportDue = time.Time{}
		nextPoll = time.Now().Add(150 * time.Millisecond)
		if !finalPoll && acked == len(blocks) {
			nextPoll = time.Now()
		}
	}
}
