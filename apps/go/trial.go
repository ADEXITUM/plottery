package main

import (
	"plottery.local/agent/internal/grbl"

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

	"plottery.local/agent/internal/sheet"
)

type trialOptions struct {
	name, start, observed, edge     string
	depth                           float64
	execute, penOut, btwriterCenter bool
}

const feed = 120 // mm/min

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

func (o trialOptions) plan() (trialPlan, error) {
	p := trialPlan{Name: o.name, Bed: [2]int{sheet.Bed.GridWidth, sheet.Bed.GridHeight}, Grid: sheet.Bed.GridPitch, ClipEdge: o.edge, Depth: o.depth, StandWidth: sheet.Bed.TipLeft, Feed: feed}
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
	xy, err := grbl.Numbers(start, 2)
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
			reserved = math.Max(reserved, sheet.Bed.TipTop)
		}
		minimum := envelope + reserved
		if distances[i] <= minimum {
			return p, fmt.Errorf("позиция на сетке выходит за зону пробы: от края %s нужен запас больше %g мм", edge, minimum)
		}
	}
	return p, nil
}

func near(a, b grbl.Position) bool {
	for i := range a {
		if math.Abs(a[i]-b[i]) > sheet.Tolerance {
			return false
		}
	}
	return true
}

type trialSession struct {
	port         io.ReadWriter
	reader       grbl.Reader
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

func (s *trialSession) status(deadline time.Time) (grbl.Status, error) {
	if err := s.ctx.Err(); err != nil {
		return grbl.Status{}, err
	}
	if err := grbl.Send(s.port, "?"); err != nil {
		return grbl.Status{}, err
	}
	line, err := s.line(deadline)
	if err != nil {
		return grbl.Status{}, err
	}
	return grbl.ParseStatus(line, s.expectedPins)
}

func (s *trialSession) verifySettings() error {
	return s.checkSettings(s.expectedPins == "XY", false)
}

func (s *trialSession) checkSettings(btWriter, movesZ bool) error {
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

func (s *trialSession) jog(move step, start grbl.Status, target grbl.Position) (err error) {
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
			_ = grbl.Send(s.port, "\x85")
		}
	}()
	if err = grbl.Send(s.port, command); err != nil {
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
		if st.Frame != start.Frame {
			return errors.New("изменилась система координат отчёта")
		}
		if st.State != "Idle" && st.State != "Jog" {
			return fmt.Errorf("проба прервана состоянием %s", st.State)
		}
		for i, v := range st.Pos {
			if v < math.Min(start.Pos[i], target[i])-sheet.Tolerance || v > math.Max(start.Pos[i], target[i])+sheet.Tolerance {
				return errors.New("координаты вышли за границу текущего отрезка")
			}
		}
		if st.State == "Idle" && near(st.Pos, target) {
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

func (s *trialSession) run(p trialPlan, start grbl.Status, output io.Writer) error {
	if err := start.Idle(); err != nil {
		return err
	}
	if err := s.verifySettings(); err != nil {
		return err
	}
	target := start.Pos
	for i, move := range p.Steps {
		fresh, err := s.status(time.Now().Add(time.Second))
		if err != nil {
			return err
		}
		if err = fresh.Idle(); err != nil {
			return err
		}
		if fresh.Frame != start.Frame || !near(fresh.Pos, target) {
			return errors.New("позиция перед отрезком изменилась")
		}
		target[0] += float64(move.DX)
		target[1] += float64(move.DY)
		if err = s.jog(move, fresh, target); err != nil {
			return fmt.Errorf("отрезок %d: %w; проверьте положение держателя перед новой пробой", i+1, err)
		}
		fmt.Fprintf(output, "Отрезок %d/%d завершён. Idle, цель %s %.3f,%.3f,%.3f мм подтверждена с допуском %.2f мм.\n", i+1, len(p.Steps), start.Frame, target[0], target[1], target[2], sheet.Tolerance)
	}
	return nil
}

func (p trialPlan) initial(r grbl.Report) (grbl.Status, string, error) {
	pins := ""
	if p.CenterProbe {
		if r.Build != "1.3a.20221114:" || r.Machine != "" && r.Machine != "BtWriter" {
			return grbl.Status{}, "", errors.New("не подтверждена ожидаемая прошивка контроллера 1.3a.20221114")
		}
		pins = "XY"
	}
	st, err := grbl.ParseStatus(r.Status, pins)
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
			st, err := grbl.ParseStatus(o.observed, "")
			if err != nil {
				return err
			}
			if err = st.Idle(); err != nil {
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
	r := grbl.Report{Port: name, Baud: grbl.Baud}
	if err = grbl.Probe(port, &r); err != nil {
		return err
	}
	st, pins, err := p.initial(r)
	if err != nil {
		return err
	}
	s := trialSession{port: port, reader: grbl.Reader{Port: port}, ctx: ctx, expectedPins: pins}
	return s.run(p, st, os.Stdout)
}
