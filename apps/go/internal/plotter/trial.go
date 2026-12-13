package plotter

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/signal"
	"time"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/sheet"
)

type TrialOptions struct {
	Name, Start, Observed, Edge     string
	Depth                           float64
	Execute, PenOut, BtWriterCenter bool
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

func (o TrialOptions) plan() (trialPlan, error) {
	p := trialPlan{Name: o.Name, Bed: [2]int{sheet.Bed.GridWidth, sheet.Bed.GridHeight}, Grid: sheet.Bed.GridPitch, ClipEdge: o.Edge, Depth: o.Depth, StandWidth: sheet.Bed.TipLeft, Feed: feed}
	p.CenterProbe = o.BtWriterCenter
	if o.BtWriterCenter && o.Name != "x" && o.Name != "y" {
		return p, errors.New("центральная проба допускает только x или y")
	}
	switch o.Name {
	case "x":
		p.Steps = []step{{2, 0}, {-2, 0}}
	case "y":
		p.Steps = []step{{0, 2}, {0, -2}}
	case "square":
		p.Steps = []step{{20, 0}, {0, 20}, {-20, 0}, {0, -20}}
	default:
		return p, errors.New("выберите -trial x, y или square")
	}
	start := o.Start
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
		if o.BtWriterCenter && distances[i] < 50 {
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

func (s *controller) jog(move step, start grbl.Status, target grbl.Position) (err error) {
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

func (s *controller) run(p trialPlan, start grbl.Status, output io.Writer) error {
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

func (o TrialOptions) Run(name string) error {
	if !o.Execute && (name != "" || o.PenOut) {
		return errors.New("для пробного плана порт и -pen-out не нужны; движение выбирается через -execute")
	}
	if o.Execute && (name == "" || !o.PenOut || o.Start == "" || o.Observed != "") {
		return errors.New("для движения укажите -port, -start X,Y и -pen-out; состояние считывается с контроллера")
	}
	p, err := o.plan()
	if err != nil {
		return err
	}
	if !o.Execute {
		if o.Observed != "" {
			if o.BtWriterCenter {
				return errors.New("по сохранённому статусу нельзя проверить сборку и настройки центральной пробы")
			}
			st, err := grbl.ParseStatus(o.Observed, "")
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
	s := controller{port: port, reader: grbl.Reader{Port: port}, ctx: ctx, expectedPins: pins}
	return s.run(p, st, os.Stdout)
}
