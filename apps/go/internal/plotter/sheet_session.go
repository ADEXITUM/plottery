package plotter

import (
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"strings"
	"time"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/motion"
)

type sheetSession struct {
	powerOn       bool
	candidate     bool
	candidateLift float64
	circleDone    bool
	*controller
	current        grbl.Position
	cancelledMoves []motion.Block // transmitted path remaining at a controlled interruption
	travelFeed     int
	writeFeed      int
	zFeed          int
	lift           float64
	trialDepth     float64
	trialFace      string
	markApproached bool   // only one inward move before the operator confirms the grid mark
	probeStep      string // only the next explicit command can advance a completed setup step
	trialReady     bool   // a fitted pen may write at exactly the bound reference
	probeRaw       string // exact Studio geometry of the last completed hover
	probeRun       uint64
	contacts       map[string]float64 // non-nil only in the web studio
	penSetting     penSetting
	liftSetting    penSetting
	scenario       bool
	corners        cornerProfile
}

func validXYFeed(v float64) bool {
	return v >= 1 && v <= 5000 && v == math.Trunc(v)
}

func (s *sheetSession) useFastFeeds() {
	s.travelFeed, s.writeFeed, s.zFeed = 5000, 5000, 1200
}

func ParseSheetFeeds(raw string) (travel, writing, z int, err error) {
	count := strings.Count(raw, ",") + 1
	if count == 2 || count == 3 {
		v, e := grbl.Numbers(raw, count)
		if e == nil && validXYFeed(v[0]) && validXYFeed(v[1]) {
			if count == 2 {
				return int(v[0]), int(v[1]), penFeed, nil
			}
			if v[2] >= 1 && v[2] <= 8000 && math.Trunc(v[2]) == v[2] {
				return int(v[0]), int(v[1]), int(v[2]), nil
			}
		}
	}
	return 0, 0, 0, errors.New("Введите целые скорости. Для переезда и письма допустимы 1–5000 мм/мин, для Z 1–8000 мм/мин.")
}

func bindSheet(ctx context.Context, port io.ReadWriter) (*sheetSession, error) {
	return identifySheet(ctx, port, false)
}

func identifySheet(ctx context.Context, port io.ReadWriter, web bool) (*sheetSession, error) {
	var r grbl.Report
	if err := grbl.Probe(port, &r); err != nil {
		return nil, err
	}
	if r.State != "Idle" {
		return nil, fmt.Errorf("контроллер сообщает %s; движение не начато", r.State)
	}
	known := r.Build == "1.3a.20221114:" && (r.Machine == "" || r.Machine == "BtWriter")
	if !web && !known {
		return nil, errors.New("для ручного режима требуется контроллер с прошивкой 1.3a.20221114")
	}
	pins := ""
	if strings.Contains(strings.TrimSuffix(r.Status, ">")+"|", "|Pn:XY|") {
		pins = "XY"
	}
	// An explicit foreign machine is never treated as an anonymous revision.
	if !known && !strings.EqualFold(r.Machine, "BtWriter") && !(r.Machine == "" && pins == "XY" && strings.HasPrefix(r.Build, "1.")) {
		return nil, errors.New("профиль контроллера не совпал")
	}
	st, err := grbl.ParseStatus(r.Status, pins)
	if err != nil {
		return nil, err
	}
	if st.Frame != "WPos" || st.State != "Idle" {
		return nil, errors.New("ожидались Idle и рабочие координаты WPos")
	}
	s := &controller{port: port, ctx: ctx, reader: grbl.Reader{Port: port}, expectedPins: pins}
	if err = s.checkSettings(true, true); err != nil {
		return nil, err
	}
	bound := &sheetSession{candidate: !known, controller: s, powerOn: r.PowerOn, current: st.Pos, travelFeed: 3000, writeFeed: 1800, zFeed: penFeed}
	if err = bound.checkPosition(); err != nil {
		return nil, err
	}
	return bound, nil
}

var errReportedPositionChanged = errors.New("контроллер изменил состояние или координаты стола")

func (s *sheetSession) checkPosition() error {
	st, err := s.status(time.Now().Add(2 * time.Second))
	if err != nil {
		return err
	}
	if st.Frame != "WPos" || st.State != "Idle" || !near(st.Pos, s.current) {
		return errReportedPositionChanged
	}
	return nil
}

func (s *sheetSession) move(target grbl.Position, speed int) error {
	path := motion.Path{Last: s.current}
	path.Move(target, speed)
	return s.stream(path, nil)
}

func (s *sheetSession) loadPageCalibration(base penSetting, face string, out io.Writer) float64 {
	s.penSetting = base.forFace(face)
	depth, err := s.penSetting.load()
	if err != nil {
		fmt.Fprintf(out, "Не удалось загрузить ход ручки: %v. Укажите его заново.\n", err)
	} else if depth == 0 && face != "" {
		fmt.Fprintln(out, "Проверьте ход касания для этой страницы.")
	}
	s.lift, err = s.liftSetting.load()
	if err != nil || math.Abs(s.lift) > 5 || s.lift*depth > 0 {
		s.lift = 0
	}
	return depth
}
