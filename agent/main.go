package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"sort"
	"strings"
	"time"

	"go.bug.st/serial"
)

type report struct {
	powerOn  bool   // observed power-on banner while opening this port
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
type lineReader struct {
	port    io.Reader
	pending []byte
}

func (r *lineReader) next(deadline time.Time) (string, error) {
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
		n, err := r.port.Read(chunk[:])
		if err != nil {
			return "", err
		}
		r.pending = append(r.pending, chunk[:n]...)
	}
	return "", os.ErrDeadlineExceeded
}

func (r *report) inspect(line string) {
	if strings.Contains(line, "POWERON_RESET") {
		r.powerOn = true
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

func send(port io.Writer, command string) error {
	n, err := io.WriteString(port, command)
	if err == nil && n != len(command) {
		return io.ErrShortWrite
	}
	return err
}

func probe(port io.ReadWriter, r *report) error {
	reader := lineReader{port: port}
	// Some USB boards boot on open and discard the first query.
	for attempt := 0; attempt < 6 && r.State == ""; attempt++ {
		if err := send(port, "?"); err != nil {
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
			line, err := reader.next(until)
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
	if err := send(port, "$I\n"); err != nil {
		return err
	}
	until := time.Now().Add(2 * time.Second)
	for {
		line, err := reader.next(until)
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

const baud = 115200

func openController(name string) (serial.Port, error) {
	mode := &serial.Mode{BaudRate: baud, DataBits: 8, Parity: serial.NoParity, StopBits: serial.OneStopBit,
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

func diagnose(name string) error {
	port, err := openController(name)
	if err != nil {
		return err
	}
	defer port.Close()
	result := report{Port: name, Baud: baud}
	if err = probe(port, &result); err != nil {
		return err
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	return enc.Encode(result)
}

func run() error {
	if len(os.Args) > 1 && os.Args[1] == "corners" {
		return cornersCommand(os.Args[2:])
	}
	if len(os.Args) > 1 && os.Args[1] == "manual" {
		return manualCommand(os.Args[2:])
	}
	if len(os.Args) > 1 && os.Args[1] == "sheet" {
		return sheetCommand(os.Args[2:])
	}
	name := flag.String("port", "", "порт плоттера, например COM3")
	list := flag.Bool("list", false, "показать последовательные порты")
	var trial trialOptions
	flag.StringVar(&trial.name, "trial", "", "проба без пера: x, y или square")
	flag.StringVar(&trial.start, "start", "", "измеренная позиция на сетке в мм от левого верхнего угла, X,Y")
	flag.StringVar(&trial.edge, "clip-edge", "", "край зажима: none (по умолчанию), left, top, bottom, right или unknown")
	flag.Float64Var(&trial.depth, "clip-depth", 0, "глубина зажима в мм, по умолчанию 23")
	flag.StringVar(&trial.observed, "observed-status", "", "проверить сохранённый отчёт GRBL без подключения")
	flag.BoolVar(&trial.execute, "execute", false, "выполнить выбранную пробу на явном порту")
	flag.BoolVar(&trial.penOut, "pen-out", false, "подтверждаю, что перо физически снято")
	flag.BoolVar(&trial.btwriterCenter, "btwriter-center", false, "наблюдаемая проба одной оси в центре стола при стабильном Pn:XY")
	flag.Parse()
	if trial != (trialOptions{}) {
		if flag.NArg() != 0 || *list {
			return errors.New("параметры пробы несовместимы с другими режимами")
		}
		return trial.run(*name)
	}
	if flag.NArg() != 0 || (*list && *name != "") || (!*list && *name == "") {
		return errors.New("укажите -list или -port COM3")
	}
	if *list {
		ports, err := serial.GetPortsList()
		if err != nil {
			return err
		}
		sort.Strings(ports)
		for _, port := range ports {
			fmt.Println(port)
		}
		return nil
	}
	return diagnose(*name)
}
