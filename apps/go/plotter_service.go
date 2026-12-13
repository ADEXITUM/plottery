package main

import (
	"plottery.local/agent/internal/grbl"

	"plottery.local/agent/internal/sheet"

	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"regexp"
	"runtime"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"go.bug.st/serial"
	"go.bug.st/serial/enumerator"
)

const simulatorName = "SIM"

var comName = regexp.MustCompile(`^COM[1-9][0-9]{0,2}$`)
var macSerialName = regexp.MustCompile(`^/dev/cu\.[A-Za-z0-9_-][A-Za-z0-9._-]*$`)

func savedPortName(name string) bool {
	return comName.MatchString(name) || macSerialName.MatchString(name)
}

type PlotterStatus struct {
	Port         string  `json:"port"`
	Phase        string  `json:"phase"`
	Message      string  `json:"message"`
	Busy         bool    `json:"busy"`
	Bound        bool    `json:"bound"`
	Down         bool    `json:"down"`
	Run          uint64  `json:"run"`
	Simulated    bool    `json:"simulated"`
	OperationLog string  `json:"operationLog"`
	Returning    bool    `json:"returning"`
	TurnPage     bool    `json:"turnPage"`
	Checked      bool    `json:"checked"`
	LiftReady    bool    `json:"liftReady"`
	LiftTrial    float64 `json:"liftTrial"`
	JobDigest    string  `json:"jobDigest"`
	X            float64 `json:"x"`
	Y            float64 `json:"y"`
	Page         int     `json:"page"`
	Pages        int     `json:"pages"`
	Face         string  `json:"face"`
	Sent         int     `json:"sent"`
	Strokes      int     `json:"strokes"`
}

type plotterService struct {
	mu      sync.Mutex // status and operation lifetime, never held during serial I/O
	state   PlotterStatus
	cancel  context.CancelFunc
	done    chan struct{}
	closing bool

	wire           sync.Mutex // sole owner of the serial protocol, including idle polling
	port           io.ReadWriteCloser
	name           string
	settingsPort   string
	usbID          string
	identify       func(string) string
	panel          *manualPanel
	checked        [32]byte
	liftReady      bool
	liftTrial      float64
	open           func(string) (io.ReadWriteCloser, error)
	notifyPageTurn func()
}

type PlotterPort struct {
	Name  string `json:"name"`
	USB   bool   `json:"usb"`
	CH340 bool   `json:"ch340"`
}

func plotterPorts() ([]PlotterPort, error) {
	names, err := serial.GetPortsList()
	if err != nil {
		return nil, err
	}
	// Read USB identifiers without opening a serial session.
	details, _ := enumerator.GetDetailedPortsList()
	ports := make(map[string]PlotterPort)
	for _, p := range details {
		ports[p.Name] = PlotterPort{p.Name, p.IsUSB, strings.EqualFold(p.VID, "1A86") && strings.EqualFold(p.PID, "7523")}
	}
	sort.Strings(names)
	result := make([]PlotterPort, 0, len(names))
	for _, name := range names {
		if runtime.GOOS == "darwin" && !macSerialName.MatchString(name) {
			continue
		}
		p := ports[name]
		p.Name = name
		result = append(result, p)
	}
	return result, nil
}

func openPlotter(name string) (io.ReadWriteCloser, error) {
	if name == simulatorName {
		port := newSimulator()
		port.pos = grbl.Position{-45, 35, 0}
		return port, nil
	}
	if !((runtime.GOOS == "windows" && comName.MatchString(name)) || (runtime.GOOS == "darwin" && macSerialName.MatchString(name))) {
		return nil, errors.New("выберите USB-порт плоттера")
	}
	p, err := grbl.Open(name)
	if err != nil {
		return nil, fmt.Errorf("не удалось открыть %s. Проверьте кабель и закройте программы, занявшие порт: %w", name, err)
	}
	return p, nil
}

func (d *plotterService) status() PlotterStatus { d.mu.Lock(); defer d.mu.Unlock(); return d.state }

// A paper change only updates the contact distance. The physical lift direction
// comes from the previously tested setup of this pen holder.
func (d *plotterService) paperContact(port, face string, distance *float64) (float64, error) {
	if d.status().Busy {
		return 0, errors.New("дождитесь завершения команды плоттера")
	}
	d.wire.Lock()
	defer d.wire.Unlock()
	d.mu.Lock()
	busy := d.done != nil || d.closing
	d.mu.Unlock()
	if busy || d.panel == nil || port != d.name || !savedPortName(port) || !slices.Contains(sheet.PaperFaces, face) {
		return 0, errors.New("выберите подключённый USB-плоттер и текущую страницу")
	}
	base, err := penSettingFor(d.settingsPort)
	if err != nil {
		return 0, err
	}
	setting := base.forFace(face)
	lift, err := d.panel.s.liftSetting.load()
	if distance == nil {
		if err != nil || lift == 0 || math.Abs(lift) > 5 {
			return 0, err
		}
		saved, err := setting.load()
		if saved*lift >= 0 {
			return 0, err
		}
		return math.Abs(saved), err
	}
	if math.IsNaN(*distance) || *distance < .1 || *distance > 10 {
		return 0, errors.New("укажите ход касания от 0,1 до 10 мм")
	}
	if err != nil {
		return 0, err
	}
	if lift == 0 || math.Abs(lift) > 5 {
		return 0, errors.New("сначала проверьте подъём ручки на этапе «Плоттер»")
	}
	return *distance, setting.save(math.Copysign(*distance, -lift))
}

func (d *plotterService) release() {
	if d.port != nil {
		_ = d.port.Close()
	}
	d.name, d.settingsPort, d.usbID, d.port, d.panel, d.checked = "", "", "", nil, nil, [32]byte{}
	d.liftReady, d.liftTrial = false, 0
}
func (d *plotterService) publishPosition() {
	d.state.Port = d.name
	p := d.panel
	d.state.Bound = p != nil && p.bound
	d.state.Down = p != nil && p.bound && p.down

	d.state.Checked = p != nil && d.checked != ([32]byte{})
	d.state.LiftReady, d.state.LiftTrial = d.liftReady, d.liftTrial
	d.state.X, d.state.Y = 0, 0
	if d.state.Bound {
		d.state.X, d.state.Y = p.at.X, p.at.Y
	}
}

// A request transfers ownership to the Go worker before returning to the WebView.
func (d *plotterService) start(phase string, work func(context.Context) (string, error)) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.closing || d.done != nil {
		return errors.New("плоттер уже выполняет команду")
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	d.cancel, d.done = cancel, done
	d.state.Run++
	d.state.Phase, d.state.Message, d.state.Busy = phase, "", true
	d.state.Returning = false
	d.state.TurnPage = false
	go func() {
		d.wire.Lock()
		defer d.wire.Unlock()
		if phase != "setup" {
			d.liftTrial = 0
		}
		if d.panel != nil {
			d.panel.s.ctx = ctx
		}
		message, err := work(ctx)
		d.mu.Lock()
		if ctx.Err() != nil || errors.Is(err, errPositionLost) {
			d.mu.Unlock()
			motion := isMovement(phase)
			interrupted := ctx.Err() != nil
			cleanCancel := interrupted && (err == nil || errors.Is(err, context.Canceled))
			if cleanCancel {
				err = nil
			}
			var kept bool
			if d.panel != nil && (motion || !interrupted) {
				frozen, haltErr := d.halt()
				if haltErr != nil {
					err = fmt.Errorf("остановка не подтверждена. Проверьте питание и кабель: %w", haltErr)
				} else if cleanCancel && motion && phase != "lift" && frozen != nil && d.panel.bound {
					kept = d.recoverStop(*frozen)
					if kept {
						err = d.rememberPosition()
					}
				}
			}
			d.checked = [32]byte{}
			if !kept {
				if motion && d.panel != nil && d.panel.bound && d.name != simulatorName {
					err = errors.Join(err, clearRestingPosition())
				}
				d.release()
			}
			d.mu.Lock()
			switch phase {
			case "print":
				d.state.Phase, message = "stopped", "Очередь печати очищена."
			case "park":
				d.state.Phase, message = "parkStopped", "Возврат в парковку остановлен."
			case "preview":
				d.state.Phase, message = "previewStopped", "Переезд к первому штриху остановлен."
			case "lift":
				d.state.Phase, message = "liftStopped", "Проба подъёма остановлена. Проверьте высоту ручки перед новой привязкой."
			case "contact":
				d.state.Phase, message = "contactStopped", "Проба касания остановлена."
			default:
				d.state.Phase, message = "cancelled", "Подключение закрыто."
			}
			if cleanCancel && motion && err == nil {
				if kept {
					message += " Следующая печать начнётся через парковку."
				} else {
					message += " Контроллер потерял отсчёт. Автовозврат недоступен."
				}
			}
		}
		if err != nil {
			d.state.Phase = "error"
			message = err.Error()
		}
		if d.panel != nil {
			d.panel.s.ctx = context.Background()
		}
		d.state.Busy, d.state.Returning, d.state.Message = false, false, message
		d.state.TurnPage = d.state.Phase == "print" && d.panel != nil && d.panel.job.NeedsPageTurn()
		d.logLocked(message)
		d.publishPosition()
		if d.state.TurnPage && d.notifyPageTurn != nil {
			go d.notifyPageTurn()
		}
		d.cancel, d.done = nil, nil
		cancel()
		close(done)
		d.mu.Unlock()
	}()
	return nil
}

var errPositionLost = errors.New("положение ручки не подтверждено")

func motionError(err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%w. Проверьте плоттер и подключитесь заново: %w", errPositionLost, err)
}

// A hold alone leaves queued G1 blocks resumable. After deceleration flush the
// planner with a GRBL soft reset. Never unlock, resume or attempt a blind return.
func (d *plotterService) halt() (*grbl.Position, error) {
	if err := grbl.Send(d.port, "!"); err != nil {
		return nil, err
	}
	end := time.Now().Add(3 * time.Second)
	seenIdle := false
	trustReference := true
	for time.Now().Before(end) {
		if err := grbl.Send(d.port, "?"); err != nil {
			return nil, err
		}
		until := minTime(end, time.Now().Add(180*time.Millisecond))
		for time.Now().Before(until) {
			line, err := d.panel.s.reader.Next(until)
			if errors.Is(err, os.ErrDeadlineExceeded) {
				break
			}
			if err != nil {
				return nil, err
			}
			if strings.Contains(line, "POWERON_RESET") || strings.HasPrefix(line, "Grbl ") || strings.HasPrefix(line, "ALARM:") || strings.HasPrefix(line, "error:") || strings.HasPrefix(line, "[MSG:Grbl_") {
				trustReference = false
			}
			var frozen *grbl.Position
			if strings.HasPrefix(line, "<") {
				st, e := grbl.ParseStatus(line, d.panel.s.expectedPins)
				if e != nil || st.Frame != "WPos" || (st.State != "Idle" && st.State != "Hold:0" && st.State != "Hold:1" && st.State != "Run") {
					trustReference = false
				} else if trustReference && (st.State == "Hold:0" || st.State == "Idle") {
					frozen = &st.Pos
				}
			}
			idle := strings.HasPrefix(line, "<Idle|")
			if idle && !seenIdle {
				// One status query from the stream may still be in flight.
				// Confirm Idle again after the hold before resetting the planner.
				seenIdle = true
				break
			}
			if strings.HasPrefix(line, "<Hold:0|") || idle || strings.HasPrefix(line, "<Alarm|") {
				if err = grbl.Send(d.port, "\x18"); err != nil {
					return nil, err
				}
				until = time.Now().Add(3 * time.Second)
				for time.Now().Before(until) {
					line, err = d.panel.s.reader.Next(until)
					if err != nil {
						return nil, err
					}
					if strings.Contains(line, "POWERON_RESET") {
						return nil, nil
					}
					if strings.HasPrefix(line, "Grbl ") {
						return frozen, nil
					}
				}
				return nil, errors.New("нет подтверждения сброса очереди")
			}
			if strings.HasPrefix(line, "<") {
				seenIdle = false
			}
		}
	}
	return nil, errors.New("нет подтверждения остановки")
}

// Keep the physical reference only across our own acknowledged soft reset on
// the still-open port. Stop itself never issues a movement.
func (d *plotterService) recoverStop(frozen grbl.Position) bool {
	p := d.panel
	s := p.s
	moves := s.cancelledMoves
	s.cancelledMoves = nil
	if len(moves) > 0 {
		_, err := checkSheetStatus(grbl.Status{State: "Idle", Frame: "WPos", Pos: frozen}, s.current, moves, 0)
		if err != nil {
			return false
		}
	} else if !near(frozen, s.current) {
		return false
	}
	s.ctx = context.Background()
	st, err := s.status(time.Now().Add(2 * time.Second))
	if err != nil || st.State != "Idle" || st.Frame != "WPos" || !near(st.Pos, frozen) {
		return false
	}
	p.adoptPosition(st.Pos)
	return true
}

func (p *manualPanel) adoptPosition(pos grbl.Position) {
	p.s.current = pos
	p.at = sheet.Point{X: p.origin.grid.X + pos[0] - p.origin.work[0], Y: p.origin.grid.Y + pos[1] - p.origin.work[1]}
	p.down = (pos[2]-p.origin.work[2])*p.s.lift < 0
}

func (d *plotterService) stop() <-chan struct{} {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.cancel != nil {
		d.state.Phase = "stopping"
		d.cancel()
	}
	return d.done
}

// Use a bounded, readable history of confirmed events; status snapshots may skip quick operations.
func (d *plotterService) logLocked(message string) {
	if message == "" {
		return
	}
	entry := time.Now().Format("15:04:05") + "  " + message
	log := entry
	if d.state.OperationLog != "" {
		log = d.state.OperationLog + "\n" + entry
	}
	if strings.Count(log, "\n") >= 50 {
		log = log[strings.IndexByte(log, '\n')+1:]
	}
	d.state.OperationLog = log
}

func isMovement(phase string) bool {
	return phase == "preview" || phase == "print" || phase == "park" || phase == "lift" || phase == "contact"
}

func (d *plotterService) stopMotion() {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.cancel != nil && isMovement(d.state.Phase) {
		d.state.Phase = "stopping"
		d.cancel()
	}
}

func (d *plotterService) connectWithSettings(name, settingsPort string) error {
	if settingsPort == "" {
		settingsPort = name
	} else if !savedPortName(settingsPort) || name == simulatorName {
		return errors.New("выберите порт с сохранёнными настройками плоттера")
	}
	return d.start("connect", func(ctx context.Context) (string, error) {
		if d.port != nil {
			return "", errors.New("сначала отключите текущий плоттер")
		}
		d.mu.Lock()
		d.state = PlotterStatus{Run: d.state.Run, Phase: "connect", Busy: true, Simulated: name == simulatorName}
		d.mu.Unlock()
		port, err := d.open(name)
		if err != nil {
			return "", err
		}
		s, err := bindSheet(ctx, port)
		if err != nil {
			port.Close()
			return "", err
		}
		if name != simulatorName {
			s.corners, _, err = loadCorners(settingsPort)
			if err == nil {
				s.penSetting, err = penSettingFor(settingsPort)
			}
			if err != nil {
				port.Close()
				return "", err
			}
			s.liftSetting = penSetting(strings.TrimSuffix(string(s.penSetting), ".depth-mm") + ".lift-mm")
		} else {
			s.corners = cornerProfile{sheet.Bed.TipRight - sheet.Bed.TipLeft, sheet.Bed.TipBottom - sheet.Bed.TipTop}
		}
		d.name, d.settingsPort, d.port, d.panel = name, settingsPort, port, &manualPanel{s: s}
		if name == simulatorName {
			// The simulated machine has a defined absolute frame, independent of its starting position.
			d.liftReady = true
			d.panel.bound = true
			d.panel.origin = sheetOrigin{grid: sheet.DesktopPark}
			d.panel.adoptPosition(s.current)
			return fmt.Sprintf("Виртуальный контроллер ответил. Положение X%g Y%g.", d.panel.at.X, d.panel.at.Y), nil
		}
		lift, liftErr := s.liftSetting.load()
		d.liftReady = liftErr == nil && lift != 0 && math.Abs(lift) <= 5
		if d.identify != nil {
			d.usbID = d.identify(name)
		}
		restored, err := d.restorePosition()
		if err != nil {
			d.release()
			return "", fmt.Errorf("чтение сохранённого положения: %w", err)
		}
		if restored {
			return "Плоттер подключён. Отсчёт стола восстановлен.", nil
		}
		return "Нет подтверждённой исходной точки.", nil
	})
}

func (d *plotterService) manual(raw string) error {
	var req manualRequest
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return err
	}
	switch req.Action {
	case "bind":
		if req.X != nil || req.Y != nil || (req.Corner != "" && req.Corner != "TR") {
			return errors.New("исходное положение задаётся у верхнего правого упора")
		}
	case "close", "forget":
	default:
		return errors.New("неизвестная команда плоттера")
	}
	return d.start("manual", func(ctx context.Context) (string, error) {
		p := d.panel
		if p == nil {
			return "", errors.New("сначала подключите плоттер")
		}
		d.checked = [32]byte{}
		if req.Action == "close" {
			d.mu.Lock()
			d.state.Page, d.state.Pages, d.state.Sent, d.state.Strokes = 0, 0, 0, 0
			d.state.JobDigest, d.state.Face = "", ""
			d.mu.Unlock()
			d.release()
			return "Плоттер отключён.", nil
		}
		if req.Action == "forget" {
			if d.name == simulatorName {
				return "", errors.New("у симулятора задана собственная система координат")
			}
			if err := clearRestingPosition(); err != nil {
				return "", err
			}
			p.bound, p.down = false, false
			return "Сохранённый отсчёт сброшен.", nil
		}
		if p.bound {
			return "", errors.New("положение ручки уже известно")
		}
		if err := p.s.checkPosition(); err != nil {
			return "", motionError(err)
		}
		p.bindAt(sheet.UpperRightStop, true)
		if err := d.rememberPosition(); err != nil {
			p.bound = false
			return "", fmt.Errorf("не удалось запомнить положение ручки: %w", err)
		}
		return "Положение у верхнего правого упора сохранено.", nil
	})
}

func (p *manualPanel) departure(clip sheet.Clip) error {
	if clip.Allows(p.at) {
		return nil
	}
	if p.fromCorner && p.at == p.origin.grid {
		return cornerEntry(clip, p.at)
	}
	return errors.New("текущее положение перекрывает зажим")
}

func (d *plotterService) prepareMove() error {
	if d.name != simulatorName {
		if err := clearRestingPosition(); err != nil {
			return err
		}
	}
	return motionError(d.panel.s.checkPosition())
}

// A positioning command stays at transport clearance at its destination.
// Its only possible segments are a vertical lift followed by an XY traverse.
func (p *manualPanel) moveRaised(at sheet.Point) error {
	s := p.s
	target := p.origin.target(at, s.lift)
	path := sheetPath{last: s.current}
	path.move(grbl.Position{s.current[0], s.current[1], target[2]}, s.zFeed)
	path.move(target, s.travelFeed)
	return s.stream(path, nil)
}

func (d *plotterService) park(clip sheet.Clip) error {
	if err := clip.Validate(); err != nil {
		return err
	}
	return d.start("park", func(ctx context.Context) (string, error) {
		p := d.panel
		if p == nil || !p.bound {
			return "", errors.New("положение ручки на столе неизвестно. Автопоиск верхнего правого упора на этой плате отключён")
		}
		if !clip.Allows(sheet.DesktopPark) || !p.s.corners.inside(sheet.DesktopPark) {
			return "", errors.New("парковка вверху справа перекрыта зажимом или находится за пределами хода")
		}
		if err := p.departure(clip); err != nil {
			return "", err
		}
		if d.name == simulatorName {
			p.s.lift = -1
		} else {
			lift, err := p.s.liftSetting.load()
			if err != nil || lift == 0 || math.Abs(lift) > 5 {
				return "", errors.New("для переезда нужен сохранённый подъём ручки")
			}
			base, err := penSettingFor(d.settingsPort)
			if err != nil {
				return "", err
			}
			for _, face := range sheet.PaperFaces {
				depth, err := base.forFace(face).load()
				if err != nil {
					return "", err
				}
				if depth*lift > 0 {
					return "", errors.New("сохранённый подъём направлен в сторону письма. Переезд отменён")
				}
			}
			p.s.lift = lift
		}
		d.checked = [32]byte{}
		if err := d.prepareMove(); err != nil {
			return "", err
		}
		if err := p.moveRaised(sheet.DesktopPark); err != nil {
			return "", motionError(err)
		}
		p.at, p.down = sheet.DesktopPark, false
		return "Ручка поднята в парковке X200 Y30.", d.rememberPosition()
	})
}

func (d *plotterService) page(raw string, print bool) error {
	return d.pageAtSpeed(raw, print, "standard")
}

func (d *plotterService) pageAtSpeed(raw string, print bool, speed string) error {
	if speed != "standard" && speed != "fast" {
		return errors.New("выберите обычную или быструю скорость печати")
	}
	job, err := sheet.Read(strings.NewReader(raw))
	if err != nil {
		return err
	}
	if job.Version != 2 || job.Home == nil || *job.Home != sheet.DesktopPark || job.UprightHatch {
		return errors.New("для печати страницы нужно свободное место для парковки вверху справа (X200 Y30)")
	}
	hash := sha256.Sum256([]byte(raw))
	phase := "preview"
	if print {
		phase = "print"
	}
	return d.start(phase, func(ctx context.Context) (string, error) {
		p := d.panel
		if p == nil || !p.bound {
			return "", errors.New("отсчёт стола недоступен")
		}
		alreadyAtStart := d.checked == hash && !p.down
		d.checked = [32]byte{}
		if err := p.s.corners.checkJob(job); err != nil {
			return "", err
		}
		if err := p.departure(job.Clip); err != nil {
			return "", err
		}
		s := p.s
		if speed == "fast" {
			travel, writing, vertical := s.travelFeed, s.writeFeed, s.zFeed
			s.travelFeed, s.writeFeed, s.zFeed = 5000, 5000, 1200
			defer func() { s.travelFeed, s.writeFeed, s.zFeed = travel, writing, vertical }()
		}
		depth := 0.
		if d.name == simulatorName {
			depth, s.lift = 2, -1
		} else {
			base, err := penSettingFor(d.settingsPort)
			if err != nil {
				return "", err
			}
			depth = s.loadPageCalibration(base, job.Face, io.Discard)
		}
		if print && depth == 0 && s.lift != 0 {
			return "", errors.New("укажите измеренное касание бумаги на этапе «Печать»")
		}
		if s.lift == 0 || (print && depth*s.lift >= 0) {
			return "", errors.New("проверьте подъём ручки на этапе «Плоттер» и касание для выбранной стороны")
		}
		if err := d.prepareMove(); err != nil {
			return "", err
		}
		n, total := 1, 1
		if job.Page != nil {
			n, total = job.Page.Number, job.Page.Total
		}
		d.mu.Lock()
		d.state.Page, d.state.Pages, d.state.Face = n, total, job.Face
		d.state.JobDigest = fmt.Sprintf("%x", hash)
		d.state.Sent, d.state.Strokes = 0, len(job.Strokes)
		if print {
			d.logLocked(fmt.Sprintf("Печать страницы %d из %d. Штрихов в очереди — %d.", n, total, len(job.Strokes)))
			d.logLocked(fmt.Sprintf("Скорость, мм/мин. Письмо %d, переезд %d, подъём и опускание %d.", s.writeFeed, s.travelFeed, s.zFeed))
		} else {
			d.logLocked(fmt.Sprintf("Страница %d. Границы листа, хода и зажима проверены.", n))
		}
		d.logLocked(fmt.Sprintf("Расчётное начало движения X%.2f Y%.2f. Контроллер WPos %.3f %.3f %.3f.", p.at.X, p.at.Y, s.current[0], s.current[1], s.current[2]))
		d.mu.Unlock()
		p.job = *job
		first := job.Strokes[0][0]
		if !print || !alreadyAtStart {
			if print {
				park := p.origin.target(sheet.DesktopPark, 0)
				if !near(s.current, park) {
					if err := s.travelTo(park); err != nil {
						return "", motionError(err)
					}
				}
				p.at, p.down = sheet.DesktopPark, false
				d.mu.Lock()
				d.logLocked("Исходная точка подтверждена: X200 Y30, ручка поднята.")
				d.mu.Unlock()
			}
			if err := p.moveRaised(first); err != nil {
				return "", motionError(err)
			}
			p.down = false
			p.at = first
			startMessage := fmt.Sprintf("Начало штриха X%.2f Y%.2f мм.", first.X, first.Y)
			if !print {
				d.checked = hash
				return startMessage, d.rememberPosition()
			}
			d.mu.Lock()
			d.logLocked(startMessage)
			d.mu.Unlock()
		}
		// Separate the last pen lift from the return. Each stream waits for
		// both planner synchronization and an Idle report at the target.
		park := sheetOrigin{grid: *job.Home, work: p.origin.target(*job.Home, 0)}
		err := s.stream(s.writingPath(job, park, depth), func(i int) {
			d.mu.Lock()
			d.state.Sent = i
			d.mu.Unlock()
		})
		if err != nil {
			return "", motionError(err)
		}
		lastLine := job.Strokes[len(job.Strokes)-1]
		p.at, p.down = lastLine[len(lastLine)-1], false
		d.mu.Lock()
		d.state.Returning = true
		d.publishPosition()
		d.logLocked(fmt.Sprintf("Последний штрих X%.2f Y%.2f. Контроллер подтвердил подъём. Возврат в парковку.", p.at.X, p.at.Y))
		d.mu.Unlock()
		if err = s.travelTo(park.work); err != nil {
			return "", motionError(fmt.Errorf("возврат в парковку не подтверждён: %w", err))
		}
		p.at, p.down = park.grid, false
		return fmt.Sprintf("Печать завершена. Штрихов %d из %d. Ручка поднята, парковка X200 Y30 подтверждена контроллером.", len(job.Strokes), len(job.Strokes)), d.rememberPosition()
	})
}

func (d *plotterService) monitor(ctx context.Context) {
	t := time.NewTicker(time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		if !d.wire.TryLock() {
			continue
		}
		if d.panel != nil {
			if err := d.panel.s.checkPosition(); err != nil {
				if d.name != simulatorName && errors.Is(err, errReportedPositionChanged) {
					if e := clearRestingPosition(); e != nil {
						err = errors.Join(err, e)
					}
				}
				d.release()
				d.mu.Lock()
				d.state.Message, d.state.Phase = "Связь или привязка потеряна. Положение ручки неизвестно. Проверьте кабель и подключитесь заново. "+err.Error(), "error"
				d.logLocked(d.state.Message)
				d.publishPosition()
				d.mu.Unlock()
			}
		}
		d.wire.Unlock()
	}
}
