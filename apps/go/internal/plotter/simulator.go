package plotter

import (
	"bytes"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"plottery.local/agent/internal/grbl"
)

// In-memory serial endpoint. It uses the same handshake, command stream,
// planner barrier and position reports as a selected USB port.
type simulatedPort struct {
	out                   bytes.Buffer
	pos                   grbl.Position
	targets               []grbl.Position
	hold, barrier, closed bool
	last                  time.Time
}

func newSimulator() *simulatedPort    { return &simulatedPort{last: time.Now()} }
func (s *simulatedPort) Close() error { s.closed = true; return nil }
func (s *simulatedPort) Read(p []byte) (int, error) {
	if s.closed {
		return 0, errors.New("кабель отключён")
	}
	s.advance()
	if s.out.Len() == 0 {
		time.Sleep(3 * time.Millisecond)
		return 0, nil
	}
	return s.out.Read(p)
}
func (s *simulatedPort) advance() {
	now := time.Now()
	for !s.hold && len(s.targets) > 0 && now.Sub(s.last) >= 8*time.Millisecond {
		s.pos = s.targets[0]
		s.targets = s.targets[1:]
		s.last = s.last.Add(8 * time.Millisecond)
		// Limit the virtual planner so Stop can interrupt a long page.
		if len(s.targets) >= 8 {
			s.out.WriteString("ok\n")
		}
	}
	if len(s.targets) == 0 {
		s.last = now
		if s.barrier {
			s.out.WriteString("ok\n")
			s.barrier = false
		}
	}
}
func (s *simulatedPort) Write(b []byte) (int, error) {
	if s.closed {
		return 0, errors.New("кабель отключён")
	}
	s.advance()
	line := strings.TrimSpace(string(b))
	switch line {
	case "?":
		state := "Idle"
		if s.hold {
			state = "Hold:0"
		} else if len(s.targets) > 0 {
			state = "Run"
		}
		fmt.Fprintf(&s.out, "<%s|WPos:%.3f,%.3f,%.3f|Pn:XY>\n", state, s.pos[0], s.pos[1], s.pos[2])
	case "$I":
		s.out.WriteString("[VER:1.3a.20221114:]\nok\n")
	case "$$":
		s.out.WriteString("$3=7\n$5=1\n$13=0\n$20=0\n$21=0\n$22=0\n$100=80\n$101=80\n$102=100\nok\n")
	case "!":
		s.hold = true
	case "\x18":
		s.hold, s.barrier, s.targets = false, false, nil
		s.out.Reset()
		s.out.WriteString("Grbl 1.3a\n")
	case "G4 P0":
		s.barrier = true
	default:
		if !strings.HasPrefix(line, "G21 G90 G94 G1 ") && !strings.HasPrefix(line, "G1 ") {
			return 0, fmt.Errorf("неизвестная команда %q", line)
		}
		target := s.pos
		if len(s.targets) > 0 {
			target = s.targets[len(s.targets)-1]
		}
		for _, field := range strings.Fields(line) {
			if i := strings.IndexByte("XYZ", field[0]); i >= 0 {
				v, err := strconv.ParseFloat(field[1:], 64)
				if err != nil {
					return 0, err
				}
				target[i] = v
			}
		}
		s.targets = append(s.targets, target)
		if len(s.targets) <= 8 {
			s.out.WriteString("ok\n")
		}
	}
	return len(b), nil
}
