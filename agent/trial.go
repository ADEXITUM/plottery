package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"time"
)

type trialOptions struct {
	name, start, observed, edge     string
	depth                           float64
	execute, penOut, btwriterCenter bool
}

const feed = 120       // mm/min
const tolerance = 0.08 // mm; status rounding and XY step resolution

type step struct {
	DX int `json:"dx_mm"`
	DY int `json:"dy_mm"`
}
type trialPlan struct {
	Name        string     `json:"trial"`
	Bed         [2]int     `json:"grid_size_mm"`
	Grid        int        `json:"grid_pitch_mm"`
	ClipEdge    string     `json:"clip_edge"`
	Depth       float64    `json:"clip_depth_mm"`
	StandWidth  float64    `json:"left_stand_mm"`
	Start       [2]float64 `json:"physical_start_mm"`
	Feed        int        `json:"feed_mm_min"`
	Steps       []step     `json:"relative_steps"`
	CenterProbe bool       `json:"btwriter_center,omitempty"`
}

func numbers(s string, n int) ([]float64, error) {
	fields := strings.Split(s, ",")
	if len(fields) != n {
		return nil, fmt.Errorf("ожидалось %d координат", n)
	}
	vals := make([]float64, n)
	for i, field := range fields {
		v, err := strconv.ParseFloat(strings.TrimSpace(field), 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
			return nil, errors.New("неверная координата")
		}
		vals[i] = v
	}
	return vals, nil
}

func (o trialOptions) plan() (trialPlan, error) {
	p := trialPlan{Name: o.name, Bed: [2]int{modelBed.GridWidth, modelBed.GridHeight}, Grid: modelBed.GridPitch, ClipEdge: o.edge, Depth: o.depth, StandWidth: modelBed.TipLeft, Feed: feed}
	p.CenterProbe = o.btwriterCenter
	if o.btwriterCenter && o.name != "x" && o.name != "y" {
		return p, errors.New("центральная проба допускает только x или y")
	}
	switch o.name {
	case "x":
		p.Steps = []step{{2, 0}, {-2, 0}}
	case "y":
		p.Steps = []step{{0, 2}, {0, -2}}
	case "square":
		p.Steps = []step{{20, 0}, {0, 20}, {-20, 0}, {0, -20}}
	default:
		return p, errors.New("выберите -trial x, y или square")
	}
	start := o.start
	if start == "" {
		start = "100,150" // illustrative grid intersection for an offline plan
	}
	xy, err := numbers(start, 2)
	if err != nil {
		return p, err
	}
	copy(p.Start[:], xy)
	switch p.ClipEdge {
	case "":
		p.ClipEdge = "none"
	case "unknown", "left", "right", "top", "bottom", "none":
	default:
		return p, errors.New("неизвестный край зажима")
	}
	if math.IsNaN(p.Depth) || math.IsInf(p.Depth, 0) || p.Depth < 0 || p.Depth > 210 || (p.ClipEdge == "none" && p.Depth != 0) {
		return p, errors.New("проверьте глубину зажима")
	}
	if p.Depth == 0 && p.ClipEdge != "none" {
		p.Depth = 23
	}
	// Before direction calibration, X/Y may be swapped or reversed. Reserve
	// clearance on either side of each physical axis and along every edge.
	var x, y int
	envelope := 0.0
	for _, s := range p.Steps {
		x += s.DX
		y += s.DY
		envelope = math.Max(envelope, math.Max(math.Abs(float64(x)), math.Abs(float64(y))))
	}
	edges := []string{"left", "right", "top", "bottom"}
	distances := []float64{p.Start[0], float64(p.Bed[0]) - p.Start[0], p.Start[1], float64(p.Bed[1]) - p.Start[1]}
	for i, edge := range edges {
		if o.btwriterCenter && distances[i] < 50 {
			return p, errors.New("для центральной пробы требуется не менее 50 мм от каждого края сетки")
		}
		reserved := 0.0
		if p.ClipEdge == "unknown" || p.ClipEdge == edge {
			reserved = p.Depth
		}
		if edge == "left" {
			reserved = math.Max(reserved, p.StandWidth)
		}
		if edge == "top" {
			reserved = math.Max(reserved, modelBed.TipTop)
		}
		minimum := envelope + reserved
		if distances[i] <= minimum {
			return p, fmt.Errorf("позиция на сетке выходит за зону пробы: от края %s нужен запас больше %g мм", edge, minimum)
		}
	}
	return p, nil
}

type position [3]float64
type motionStatus struct {
	state, frame string
	pos          position
}

func parseStatus(line, expectedPins string) (motionStatus, error) {
	var st motionStatus
	if !strings.HasPrefix(line, "<") || !strings.HasSuffix(line, ">") {
		return st, errors.New("нет отчёта GRBL")
	}
	fields := strings.Split(line[1:len(line)-1], "|")
	st.state = fields[0]
	pins := ""
	seenPins := false
	for _, field := range fields[1:] {
		key, val, hasValue := strings.Cut(field, ":")
		if !hasValue {
			return st, errors.New("некорректное поле отчёта")
		}
		switch key {
		case "Pn":
			if seenPins {
				return st, errors.New("повтор поля Pn в отчёте")
			}
			pins = val
			seenPins = true
			if val != "" && expectedPins == "" {
				return st, fmt.Errorf("блокировка: активны входы Pn:%s", val)
			}
		case "WPos", "MPos":
			if st.frame != "" {
				return st, errors.New("неоднозначная система координат")
			}
			xyz, err := numbers(val, 3)
			if err != nil {
				return st, err
			}
			st.frame = key
			copy(st.pos[:], xyz)
		}
	}
	if pins != expectedPins {
		return st, fmt.Errorf("изменились входы: ожидалось Pn:%s, получено Pn:%s", expectedPins, pins)
	}
	if st.frame == "" {
		return st, errors.New("в отчёте отсутствуют координаты XYZ")
	}
	return st, nil
}

func (st motionStatus) idle() error {
	if st.state != "Idle" {
		return fmt.Errorf("ожидался Idle, контроллер сообщил %s", st.state)
	}
	return nil
}

func near(a, b position) bool {
	for i := range a {
		if math.Abs(a[i]-b[i]) > tolerance {
			return false
		}
	}
	return true
}

type trialSession struct {
	port         io.ReadWriter
	reader       lineReader
	ctx          context.Context
	expectedPins string
}

func (s *trialSession) line(until time.Time) (string, error) {
	for {
		if err := s.ctx.Err(); err != nil {
			return "", err
		}
		if !time.Now().Before(until) {
			return "", os.ErrDeadlineExceeded
		}
		line, err := s.reader.next(minTime(until, time.Now().Add(150*time.Millisecond)))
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

func (s *trialSession) status(deadline time.Time) (motionStatus, error) {
	if err := s.ctx.Err(); err != nil {
		return motionStatus{}, err
	}
	if err := send(s.port, "?"); err != nil {
		return motionStatus{}, err
	}
	line, err := s.line(deadline)
	if err != nil {
		return motionStatus{}, err
	}
	return parseStatus(line, s.expectedPins)
}

func (s *trialSession) verifySettings() error {
	return s.checkSettings(s.expectedPins == "XY", false)
}

func (s *trialSession) checkSettings(btWriter, movesZ bool) error {
	if err := send(s.port, "$$\n"); err != nil {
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

func (s *trialSession) jog(move step, start motionStatus, target position) (err error) {
	if err := s.ctx.Err(); err != nil {
		return err
	}
	axis, delta := "X", move.DX
	if move.DY != 0 {
		axis, delta = "Y", move.DY
	}
	command := fmt.Sprintf("$J=G21 G91 %s%d F%d\n", axis, delta, feed)
	// A partial write, lost acknowledgement or stalled leg has an unknown
	// result. Cancel that jog once. Never retransmit or move back on error.
	defer func() {
		if err != nil {
			_ = send(s.port, "\x85")
		}
	}()
	if err = send(s.port, command); err != nil {
		return err
	}
	ack, err := s.line(time.Now().Add(2 * time.Second))
	if err != nil {
		return err
	}
	if ack != "ok" {
		return fmt.Errorf("нет подтверждения команды: %q", ack)
	}
	duration := time.Duration(math.Abs(float64(delta)) * 60 / float64(feed) * float64(time.Second))
	deadline := time.Now().Add(duration + 3*time.Second)
	for time.Now().Before(deadline) {
		st, err := s.status(minTime(deadline, time.Now().Add(time.Second)))
		if err != nil {
			return err
		}
		if st.frame != start.frame {
			return errors.New("изменилась система координат отчёта")
		}
		if st.state != "Idle" && st.state != "Jog" {
			return fmt.Errorf("проба прервана состоянием %s", st.state)
		}
		for i, v := range st.pos {
			if v < math.Min(start.pos[i], target[i])-tolerance || v > math.Max(start.pos[i], target[i])+tolerance {
				return errors.New("координаты вышли за границу текущего отрезка")
			}
		}
		if st.state == "Idle" && near(st.pos, target) {
			return nil
		}
		select {
		case <-s.ctx.Done():
			return s.ctx.Err()
		case <-time.After(200 * time.Millisecond):
		}
	}
	return errors.New("контроллер не подтвердил окончание отрезка в заданной точке")
}

func (s *trialSession) run(p trialPlan, start motionStatus, output io.Writer) error {
	if err := start.idle(); err != nil {
		return err
	}
	if err := s.verifySettings(); err != nil {
		return err
	}
	target := start.pos
	for i, move := range p.Steps {
		fresh, err := s.status(time.Now().Add(time.Second))
		if err != nil {
			return err
		}
		if err = fresh.idle(); err != nil {
			return err
		}
		if fresh.frame != start.frame || !near(fresh.pos, target) {
			return errors.New("позиция перед отрезком изменилась")
		}
		target[0] += float64(move.DX)
		target[1] += float64(move.DY)
		if err = s.jog(move, fresh, target); err != nil {
			return fmt.Errorf("отрезок %d: %w; проверьте положение держателя перед новой пробой", i+1, err)
		}
		fmt.Fprintf(output, "Отрезок %d/%d завершён. Idle, цель %s %.3f,%.3f,%.3f мм подтверждена с допуском %.2f мм.\n", i+1, len(p.Steps), start.frame, target[0], target[1], target[2], tolerance)
	}
	return nil
}

func (p trialPlan) initial(r report) (motionStatus, string, error) {
	pins := ""
	if p.CenterProbe {
		if r.Build != "1.3a.20221114:" || r.Machine != "" && r.Machine != "BtWriter" {
			return motionStatus{}, "", errors.New("не подтверждена ожидаемая прошивка контроллера 1.3a.20221114")
		}
		pins = "XY"
	}
	st, err := parseStatus(r.Status, pins)
	return st, pins, err
}

func (o trialOptions) run(name string) error {
	if !o.execute && (name != "" || o.penOut) {
		return errors.New("для пробного плана порт и -pen-out не нужны; движение выбирается через -execute")
	}
	if o.execute && (name == "" || !o.penOut || o.start == "" || o.observed != "") {
		return errors.New("для движения укажите -port, -start X,Y и -pen-out; состояние считывается с контроллера")
	}
	p, err := o.plan()
	if err != nil {
		return err
	}
	if !o.execute {
		if o.observed != "" {
			if o.btwriterCenter {
				return errors.New("по сохранённому статусу нельзя проверить сборку и настройки центральной пробы")
			}
			st, err := parseStatus(o.observed, "")
			if err != nil {
				return err
			}
			if err = st.idle(); err != nil {
				return err
			}
		}
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		return enc.Encode(p)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	port, err := openMovementController(name)
	if err != nil {
		return err
	}
	defer port.Close()
	r := report{Port: name, Baud: baud}
	if err = probe(port, &r); err != nil {
		return err
	}
	st, pins, err := p.initial(r)
	if err != nil {
		return err
	}
	s := trialSession{port: port, reader: lineReader{port: port}, ctx: ctx, expectedPins: pins}
	return s.run(p, st, os.Stdout)
}
