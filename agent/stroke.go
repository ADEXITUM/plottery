package main

import (
	"errors"
	"fmt"
	"math"
	"os"
	"strings"
	"time"
)

// GRBL acknowledges a line when it enters the planner. Keep its RX window
// below 96 bytes and stop at each pen lift, not at polyline vertices.
func (s *sheetSession) stroke(points []gridPoint, origin sheetOrigin, depth float64, speed int) (err error) {
	if len(points) == 0 {
		return nil
	}
	if len(points) == 1 {
		return s.move(origin.target(points[0], depth), speed)
	}
	start := s.current
	low, high, last := start, start, start
	var batch []string
	bytes := 0
	defer func() {
		if err != nil {
			_ = send(s.port, "!")
		}
	}()
	for _, p := range points {
		target := origin.target(p, depth)
		for i := range target {
			target[i] = math.Round(target[i]*1000) / 1000
		}
		if target == last {
			continue
		}
		cmd := fmt.Sprintf("G21 G90 G94 G1 X%.3f Y%.3f F%d\n", target[0], target[1], speed)
		if bytes+len(cmd) > 96 {
			if err = s.strokeBatch(batch, low, high); err != nil {
				return err
			}
			batch = batch[:0]
			bytes = 0
		}
		for i := 0; i < 2; i++ {
			low[i] = math.Min(low[i], target[i])
			high[i] = math.Max(high[i], target[i])
		}
		batch = append(batch, cmd)
		bytes += len(cmd)
		last = target
	}
	if len(batch) == 0 {
		return nil
	}
	if err = s.strokeBatch(batch, low, high); err != nil {
		return err
	}
	// Some BtWriter builds acknowledge zero dwell before the axes settle.
	if err = s.strokeBatch([]string{"G4 P0\n"}, low, high); err != nil {
		return err
	}
	if err = s.waitStrokeEnd(low, high, last); err != nil {
		return err
	}
	s.current = last
	return nil
}

func strokeStatus(st motionStatus, low, high position) error {
	if st.frame != "WPos" || st.state != "Idle" && st.state != "Run" {
		return fmt.Errorf("штрих прерван: %s %s", st.state, st.frame)
	}
	for i, v := range st.pos {
		if v < low[i]-tolerance || v > high[i]+tolerance {
			return fmt.Errorf("позиция %v вышла за границы штриха", st.pos)
		}
	}
	return nil
}

func (s *sheetSession) waitStrokeEnd(low, high, target position) error {
	until := time.Now().Add(15 * time.Minute)
	lastChange := time.Now()
	var previous position
	for time.Now().Before(until) {
		st, err := s.status(time.Now().Add(2 * time.Second))
		if err != nil {
			return err
		}
		if err = strokeStatus(st, low, high); err != nil {
			return err
		}
		if st.state == "Idle" && near(st.pos, target) {
			return nil
		}
		if st.pos != previous {
			previous = st.pos
			lastChange = time.Now()
		}
		if time.Since(lastChange) > 4*time.Second {
			return fmt.Errorf("конец штриха не подтверждён: %s %v, цель %v", st.state, st.pos, target)
		}
		select {
		case <-s.ctx.Done():
			return s.ctx.Err()
		case <-time.After(40 * time.Millisecond):
		}
	}
	return errors.New("истекло время ожидания конца штриха")
}

func (s *sheetSession) strokeBatch(batch []string, low, high position) error {
	for _, line := range batch {
		if err := s.ctx.Err(); err != nil {
			return err
		}
		if err := send(s.port, line); err != nil {
			return err
		}
	}
	acks := len(batch)
	pendingStatus := false
	nextPoll := time.Now()
	// A pending acknowledgement can wait for earlier blocks already in the
	// controller. Bound the wait as well as monitoring position and replies.
	deadline := nextPoll.Add(15 * time.Minute)
	var reportDeadline time.Time
	progress := time.Now()
	var lastPos position
	for acks > 0 || pendingStatus {
		if err := s.ctx.Err(); err != nil {
			return err
		}
		now := time.Now()
		if !now.Before(deadline) {
			return errors.New("истекло время ожидания очереди плоттера")
		}
		if now.Sub(progress) > 4*time.Second {
			return errors.New("нет подтверждения или движения внутри штриха")
		}
		if !pendingStatus && !now.Before(nextPoll) {
			if err := send(s.port, "?"); err != nil {
				return err
			}
			pendingStatus = true
			reportDeadline = now.Add(2 * time.Second)
		}
		until := nextPoll
		if pendingStatus {
			until = reportDeadline
		}
		line, err := s.line(until)
		if errors.Is(err, os.ErrDeadlineExceeded) && !pendingStatus {
			continue
		}
		if err != nil {
			return err
		}
		if line == "ok" && acks > 0 {
			acks--
			progress = time.Now()
			continue
		}
		if !strings.HasPrefix(line, "<") {
			return fmt.Errorf("неожиданный ответ внутри штриха: %s", line)
		}
		st, err := parseStatus(line, s.expectedPins)
		if err != nil {
			return err
		}
		if err = strokeStatus(st, low, high); err != nil {
			return err
		}
		if st.pos != lastPos {
			progress = time.Now()
			lastPos = st.pos
		}
		pendingStatus = false
		nextPoll = time.Now().Add(150 * time.Millisecond)
	}
	return nil
}
