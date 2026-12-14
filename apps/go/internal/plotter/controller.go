package plotter

import (
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"strconv"
	"strings"
	"time"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/sheet"
)

func near(a, b grbl.Position) bool {
	for i := range a {
		if math.Abs(a[i]-b[i]) > sheet.Tolerance {
			return false
		}
	}
	return true
}

type controller struct {
	port         io.ReadWriter
	reader       grbl.Reader
	ctx          context.Context
	expectedPins string
}

func (s *controller) line(until time.Time) (string, error) {
	for {
		if err := s.ctx.Err(); err != nil {
			return "", err
		}
		if !time.Now().Before(until) {
			return "", os.ErrDeadlineExceeded
		}
		line, err := s.reader.Next(minTime(until, time.Now().Add(150*time.Millisecond)))
		if errors.Is(err, os.ErrDeadlineExceeded) {
			continue
		}
		if err != nil {
			return "", err
		}
		if strings.HasPrefix(line, "Grbl ") || strings.HasPrefix(line, "ALARM:") || strings.HasPrefix(line, "error:") ||
			strings.Contains(line, "POWERON_RESET") || strings.HasPrefix(line, "[MSG:Grbl_") {
			return "", fmt.Errorf("контроллер прервал пробу: %s", line)
		}
		if line != "" {
			return line, nil
		}
	}
}
func minTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}

// A status query is a single read-only byte. A transient zero-byte result
// can be retried without injecting partial G-code or repeating a movement.
func (s *controller) queryStatus() error {
	for attempt := 0; ; attempt++ {
		if err := s.ctx.Err(); err != nil {
			return err
		}
		err := grbl.Send(s.port, "?")
		if err == nil {
			return nil
		}
		var short *grbl.ShortWrite
		if attempt >= 2 || !errors.As(err, &short) || short.Written != 0 {
			return fmt.Errorf("запрос состояния: %w", err)
		}
		select {
		case <-s.ctx.Done():
			return s.ctx.Err()
		case <-time.After(20 * time.Millisecond):
		}
	}
}

func (s *controller) status(deadline time.Time) (grbl.Status, error) {
	if err := s.ctx.Err(); err != nil {
		return grbl.Status{}, err
	}
	if err := s.queryStatus(); err != nil {
		return grbl.Status{}, err
	}
	line, err := s.line(deadline)
	if err != nil {
		return grbl.Status{}, err
	}
	return grbl.ParseStatus(line, s.expectedPins)
}

func (s *controller) verifySettings() error {
	return s.checkSettings(s.expectedPins == "XY", false)
}

func (s *controller) checkSettings(btWriter, movesZ bool) error {
	if err := grbl.Send(s.port, "$$\n"); err != nil {
		return err
	}
	deadline := time.Now().Add(2 * time.Second)
	expected := map[string]float64{"$13": 0}
	if btWriter {
		expected = map[string]float64{"$3": 7, "$5": 1, "$13": 0, "$20": 0, "$21": 0, "$22": 0, "$100": 80, "$101": 80}
	}
	if movesZ {
		expected["$102"] = 100
	}
	seen := make(map[string]bool, len(expected))
	for {
		line, err := s.line(deadline)
		if err != nil {
			return err
		}
		switch {
		case line == "ok":
			if len(seen) != len(expected) {
				return errors.New("не получены все требуемые настройки GRBL")
			}
			return nil
		case strings.HasPrefix(line, "$"):
			key, value, found := strings.Cut(line, "=")
			if !found {
				return fmt.Errorf("неверный ответ на запрос настроек: %q", line)
			}
			if match, required := expected[key]; required {
				got, err := strconv.ParseFloat(value, 64)
				if err != nil || got != match || seen[key] {
					return fmt.Errorf("не подтверждена настройка %s=%g", key, match)
				}
				seen[key] = true
			}
		default:
			return fmt.Errorf("неожиданный ответ на запрос настроек: %q", line)
		}
	}
}
