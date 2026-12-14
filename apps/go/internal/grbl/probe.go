// Package grbl handles the serial transport, controller identification and status reports.
package grbl

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"go.bug.st/serial"
)

type Report struct {
	PowerOn  bool   `json:"-"` // observed power-on banner while opening this port
	Port     string `json:"port"`
	Baud     int    `json:"baud"`
	State    string `json:"state"`
	Status   string `json:"status"`
	Firmware string `json:"firmware,omitempty"`
	Machine  string `json:"machine,omitempty"`
	Build    string `json:"build,omitempty"`
}

// Keep complete and partial lines between reads. A serial read timeout is
// (0, nil), so a missing terminator must also obey the overall deadline.
type Reader struct {
	Port    io.Reader
	pending []byte
}

func (r *Reader) Next(deadline time.Time) (string, error) {
	var chunk [512]byte
	for time.Now().Before(deadline) {
		if len(r.pending) > 8192 {
			return "", errors.New("слишком длинный ответ контроллера")
		}
		if i := bytes.IndexByte(r.pending, '\n'); i >= 0 {
			line := strings.TrimSpace(string(r.pending[:i]))
			r.pending = r.pending[i+1:]
			return line, nil
		}
		n, err := r.Port.Read(chunk[:])
		if err != nil {
			return "", err
		}
		r.pending = append(r.pending, chunk[:n]...)
	}
	return "", os.ErrDeadlineExceeded
}

func (r *Report) inspect(line string) {
	if strings.Contains(line, "POWERON_RESET") {
		r.PowerOn = true
	}
	if msg, ok := strings.CutPrefix(line, "[MSG:"); ok && strings.HasSuffix(msg, "]") {
		msg = strings.TrimSuffix(msg, "]")
		switch {
		case strings.HasPrefix(msg, "Grbl_"):
			r.Firmware = msg
		case strings.HasPrefix(msg, "Using machine:"):
			r.Machine = strings.TrimSpace(strings.TrimPrefix(msg, "Using machine:"))
		}
	}
	if !strings.HasPrefix(line, "<") || !strings.HasSuffix(line, ">") {
		return
	}
	state, _, hasFields := strings.Cut(line[1:len(line)-1], "|")
	if !hasFields {
		return
	}
	base, _, _ := strings.Cut(state, ":")
	switch base {
	case "Idle", "Alarm", "Run", "Hold", "Door", "Jog", "Check", "Home", "Sleep":
		r.State, r.Status = state, line
	}
}

// A truncated line may remain in the controller's parser. Never replay motion
// or append another command. Only an unsent, read-only query is retryable.
type ShortWrite struct {
	Written  int
	Expected int
}

func (e *ShortWrite) Error() string {
	return fmt.Sprintf("порт принял %d из %d байт (short write)", e.Written, e.Expected)
}

func (e *ShortWrite) Unwrap() error { return io.ErrShortWrite }

func Send(port io.Writer, command string) error {
	n, err := io.WriteString(port, command)
	if (err == nil || err == io.ErrShortWrite) && n != len(command) {
		return &ShortWrite{Written: n, Expected: len(command)}
	}
	return err
}

func Probe(port io.ReadWriter, r *Report) error {
	reader := Reader{Port: port}
	// Some USB boards boot on open and discard the first query.
	for attempt := 0; attempt < 6 && r.State == ""; attempt++ {
		if err := Send(port, "?"); err != nil {
			// A just-opened USB adapter can accept zero bytes. Only retry the
			// single-byte, read-only status query, never a motion command.
			if errors.Is(err, io.ErrShortWrite) && attempt < 5 {
				time.Sleep(80 * time.Millisecond)
				continue
			}
			return err
		}
		until := time.Now().Add(700 * time.Millisecond)
		for r.State == "" {
			line, err := reader.Next(until)
			if errors.Is(err, os.ErrDeadlineExceeded) {
				break
			}
			if err != nil {
				return err
			}
			r.inspect(line)
		}
	}
	if r.State == "" {
		return errors.New("контроллер не ответил отчётом состояния GRBL")
	}
	if r.State != "Idle" && r.State != "Alarm" {
		return nil // Report ongoing activity without queuing a line command.
	}
	if err := Send(port, "$I\n"); err != nil {
		return err
	}
	until := time.Now().Add(2 * time.Second)
	for {
		line, err := reader.Next(until)
		if err != nil {
			// Some BtWriter alarm states answer realtime status but hold all
			// line commands, including $I. Preserve the known alarm for callers.
			if r.State == "Alarm" && errors.Is(err, os.ErrDeadlineExceeded) {
				return nil
			}
			return fmt.Errorf("чтение версии GRBL: %w", err)
		}
		switch {
		case strings.HasPrefix(line, "[VER:") && strings.HasSuffix(line, "]"):
			r.Build = strings.TrimSuffix(strings.TrimPrefix(line, "[VER:"), "]")
		case line == "ok" && r.Build != "":
			return nil
		case strings.HasPrefix(line, "error:"), strings.HasPrefix(line, "ALARM:"), strings.HasPrefix(line, "Grbl "):
			return fmt.Errorf("контроллер прервал запрос версии: %s", line)
		default:
			r.inspect(line)
		}
	}
}

const Baud = 115200

func Open(name string) (serial.Port, error) {
	mode := &serial.Mode{BaudRate: Baud, DataBits: 8, Parity: serial.NoParity, StopBits: serial.OneStopBit,
		InitialStatusBits: &serial.ModemOutputBits{DTR: false, RTS: false}}
	port, err := serial.Open(name, mode)
	if err != nil {
		return nil, fmt.Errorf("открытие %s: %w", name, err)
	}
	if err = port.SetReadTimeout(120 * time.Millisecond); err != nil {
		port.Close()
		return nil, err
	}
	return port, nil
}
