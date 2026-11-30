package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"math"
	"os"
	"os/signal"
	"strings"
	"time"
)

type sheetSession struct {
	*trialSession
	current    position
	travelFeed int
	writeFeed  int
	penSetting penSetting
}

func validXYFeed(v float64) bool {
	return v >= 1 && v <= 5000 && v == math.Trunc(v)
}

func bindSheet(ctx context.Context, port io.ReadWriter) (*sheetSession, error) {
	var r report
	if err := probe(port, &r); err != nil {
		return nil, err
	}
	if r.State != "Idle" {
		return nil, fmt.Errorf("контроллер сообщает %s; движение не начато", r.State)
	}
	if r.Build != "1.3a.20221114:" || r.Machine != "" && r.Machine != "BtWriter" {
		return nil, errors.New("для ручного режима требуется BtWriter сборки 1.3a.20221114")
	}
	pins := ""
	if strings.Contains(strings.TrimSuffix(r.Status, ">")+"|", "|Pn:XY|") {
		pins = "XY"
	}
	st, err := parseStatus(r.Status, pins)
	if err != nil {
		return nil, err
	}
	if st.frame != "WPos" || st.state != "Idle" {
		return nil, errors.New("ожидались Idle и рабочие координаты WPos")
	}
	s := &trialSession{port: port, ctx: ctx, reader: lineReader{port: port}, expectedPins: pins}
	if err = s.checkSettings(true); err != nil {
		return nil, err
	}
	bound := &sheetSession{trialSession: s, current: st.pos, travelFeed: 3000, writeFeed: 1800}
	if err = bound.checkPosition(); err != nil {
		return nil, err
	}
	return bound, nil
}

func (s *sheetSession) checkPosition() error {
	st, err := s.status(time.Now().Add(2 * time.Second))
	if err != nil {
		return err
	}
	if st.frame != "WPos" || st.state != "Idle" || !near(st.pos, s.current) {
		return errors.New("контроллер изменил состояние или позицию. Требуется новая привязка")
	}
	return nil
}

// One acknowledged absolute move at a time. All coordinates are in the
// work frame bound on this connection. Never retry an ambiguous command.
func (s *sheetSession) move(target position, speed int) (err error) {
	if err = s.ctx.Err(); err != nil {
		return err
	}
	for i := range target {
		target[i] = math.Round(target[i]*1000) / 1000
	}
	if target == s.current {
		return nil
	}
	var command strings.Builder
	command.WriteString("G21 G90 G94 G1")
	distance := 0.
	for i, axis := range []string{"X", "Y", "Z"} {
		if target[i] != s.current[i] {
			fmt.Fprintf(&command, " %s%.3f", axis, target[i])
			distance = math.Hypot(distance, target[i]-s.current[i])
		}
	}
	fmt.Fprintf(&command, " F%d\n", speed)
	defer func() {
		if err != nil {
			_ = send(s.port, "!")
		}
	}()
	if err = send(s.port, command.String()); err != nil {
		return err
	}
	ack, err := s.line(time.Now().Add(3 * time.Second))
	if err != nil {
		return err
	}
	if ack != "ok" {
		return fmt.Errorf("команда не подтверждена: %s", ack)
	}
	end := time.Now().Add(3*time.Second + time.Duration(distance*60/float64(speed)*float64(time.Second)))
	for time.Now().Before(end) {
		st, err := s.status(minTime(end, time.Now().Add(2*time.Second)))
		if err != nil {
			return err
		}
		if st.frame != "WPos" || (st.state != "Idle" && st.state != "Run") {
			return fmt.Errorf("движение прервано: %s %s", st.state, st.frame)
		}
		for i, v := range st.pos {
			if v < math.Min(target[i], s.current[i])-tolerance || v > math.Max(target[i], s.current[i])+tolerance {
				return errors.New("позиция вышла за пределы выполняемого отрезка")
			}
		}
		if st.state == "Idle" && near(st.pos, target) {
			s.current = target
			return nil
		}
		select {
		case <-s.ctx.Done():
			return s.ctx.Err()
		case <-time.After(35 * time.Millisecond):
		}
	}
	return errors.New("контроллер не подтвердил конец отрезка")
}

// Keep Ctrl+C effective both during a move and while waiting for an operator.
func operatorLines(ctx context.Context, input io.Reader) <-chan string {
	ch := make(chan string)
	go func() {
		defer close(ch)
		scanner := bufio.NewScanner(input)
		for scanner.Scan() {
			select {
			case <-ctx.Done():
				return
			case ch <- strings.TrimSpace(scanner.Text()):
			}
		}
	}()
	return ch
}

func sheetConsole(s *sheetSession, job *sheetFile, input io.Reader, out io.Writer) error {
	ctx, done := context.WithCancel(s.ctx)
	defer done()
	lines := operatorLines(ctx, input)
	ask := func(message string) (string, error) {
		fmt.Fprintln(out, message)
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case v, ok := <-lines:
			if !ok {
				return "", io.EOF
			}
			return v, nil
		}
	}
	fmt.Fprintf(out, "Соединение открыто. WPos %.3f, %.3f, %.3f. Входы Pn: %q.\n", s.current[0], s.current[1], s.current[2], s.expectedPins)
	answer, err := ask("Ручка поднята. Введите её нынешние X,Y по сетке в мм (пример: 100,150) или R, если каретка стоит у измеренного правого верхнего упора X216 Y22. Enter — выход.")
	if err != nil || answer == "" {
		return err
	}
	point := upperRightStop
	if !strings.EqualFold(answer, "r") {
		xy, err := numbers(answer, 2)
		if err != nil {
			return err
		}
		point = gridPoint{xy[0], xy[1]}
	}
	origin := sheetOrigin{grid: point, work: s.current}
	if point == upperRightStop {
		if err = job.checkRightApproach(); err != nil {
			return err
		}
	} else if !job.Clip.allows(point) {
		return errors.New("точка привязки попала за границу, на подставку или на зажим")
	}
	fmt.Fprintf(out, "Привязано: сетка %.1f, %.1f мм. Ctrl+C останавливает задание.\n", point.X, point.Y)
	progress := func(i int) {
		if i%10 == 0 || i == len(job.Strokes) {
			fmt.Fprintf(out, "Штрих %d/%d\n", i, len(job.Strokes))
		}
	}
	depth, err := s.penSetting.load()
	if err != nil {
		fmt.Fprintf(out, "Не удалось загрузить ход ручки: %v. Укажите его заново.\n", err)
	}
	for {
		message := "1 — проба Z на месте, 2 — обвести лист поднятой ручкой, 4 — пробная линия 10 мм вправо от точки привязки, 5 — подъехать поднятой ручкой к первому штриху задания, 0 — выход"
		if origin.grid == upperRightStop {
			start := job.Strokes[0][0]
			message = fmt.Sprintf("5 — въехать с упора поднятой ручкой к X %.2f, Y %.2f мм. Проверьте просвет над краем бумаги по пути. 0 — выход.", start.X, start.Y)
		}
		if origin.grid != upperRightStop {
			message += "; 7 — сохранить или изменить ход ручки"
			if depth != 0 {
				message += fmt.Sprintf("; 3 — написать лист с ходом %g мм (та же установка ручки и бумаги)", depth)
			}
		}
		message += fmt.Sprintf("; 6 — скорость XY (переезд %d, письмо %d мм/мин)", s.travelFeed, s.writeFeed)
		action, err := ask(message)
		if err != nil || action == "0" || action == "" {
			return err
		}
		if origin.grid == upperRightStop && action != "5" && action != "6" {
			continue
		}
		if err = s.checkPosition(); err != nil {
			return err
		}
		switch action {
		case "7":
			raw, err := ask("Введите ход ручки со знаком в мм для этой ручки и бумаги. 0 — забыть, Enter — отмена. Сохранение не двигает каретку.")
			if err != nil {
				return err
			}
			if raw == "" {
				continue
			}
			var d float64
			if raw != "0" {
				d, err = parsePenDepth(raw)
				if err != nil {
					fmt.Fprintln(out, err)
					continue
				}
			}
			if err = s.penSetting.save(d); err != nil {
				return err
			}
			depth = d
		case "6":
			raw, err := ask("Введите две целые скорости в мм/мин через запятую: переезд,письмо. Например, 3000,1800. Enter — оставить текущие.")
			if err != nil {
				return err
			}
			if raw == "" {
				continue
			}
			v, err := numbers(raw, 2)
			if err != nil || !validXYFeed(v[0]) || !validXYFeed(v[1]) {
				fmt.Fprintln(out, "Допустимы две целые скорости от 1 до 5000 мм/мин.")
				continue
			}
			s.travelFeed, s.writeFeed = int(v[0]), int(v[1])
		case "5":
			start := job.Strokes[0][0] // loadSheet validated every point and the pen-up travel area.
			if err = s.move(origin.target(start, 0), s.travelFeed); err != nil {
				return err
			}
			origin = sheetOrigin{grid: start, work: s.current}
			fmt.Fprintf(out, "У первого штриха. Точка привязки теперь X %.2f, Y %.2f мм по сетке.\n", start.X, start.Y)
		case "1", "4":
			lineEnd := gridPoint{X: origin.grid.X + 10, Y: origin.grid.Y}
			instruction := "После ввода держатель пройдёт этот ход и вернётся."
			if action == "4" {
				if !job.Clip.allows(lineEnd) {
					fmt.Fprintln(out, "Для линии требуется 10 мм свободной рабочей зоны вправо от точки привязки.")
					continue
				}
				instruction = "Проверьте, что под кончиком и на 10 мм вправо лежит бумага. После ввода ручка опустится один раз, проведёт линию вправо, поднимется и вернётся."
			}
			raw, err := ask(instruction + " Введите ход Z со знаком в мм от поднятой ручки (0.1…5 по модулю, направление по настройке «Пера»). Enter — отмена.")
			if err != nil {
				return err
			}
			if raw == "" {
				continue
			}
			d, err := parsePenDepth(raw)
			if err != nil {
				fmt.Fprintln(out, "Допустимый ход от 0.1 до 5 мм со знаком.")
				continue
			}
			if err = s.checkPosition(); err != nil {
				return err
			}
			if err = s.penSetting.save(0); err != nil {
				return err
			}
			depth = 0
			confirmation := "Касание лёгкое, после возврата кончик над бумагой? 1 — да, Enter — повторить настройку."
			if action == "4" {
				line := sheetFile{Clip: job.Clip, Strokes: [][]gridPoint{{origin.grid, lineEnd}}}
				if err = s.follow(&line, origin, d, func(int) {}); err != nil {
					return err
				}
				confirmation = "На бумаге сплошная линия 10 мм без продавливания, ручка поднялась один раз и вернулась без стука? 1 — да, Enter — повторить настройку."
			} else {
				if err = s.move(origin.target(origin.grid, d), feed); err != nil {
					return err
				}
				if err = s.move(origin.work, feed); err != nil {
					return err
				}
			}
			ok, err := ask(confirmation)
			if err != nil {
				return err
			}
			if ok == "1" {
				if err = s.penSetting.save(d); err != nil {
					return err
				}
				depth = d
			}
		case "2", "3":
			down := 0.
			if action == "3" {
				if depth == 0 {
					fmt.Fprintln(out, "Сначала проверьте касание.")
					continue
				}
				down = depth
			}
			if err = s.follow(job, origin, down, progress); err != nil {
				return err
			}
			fmt.Fprintln(out, "Лист пройден. Каретка вернулась в точку привязки.")
		default:
			fmt.Fprintln(out, "Выберите пункт меню.")
		}
	}
}

func sheetCommand(args []string) error {
	flags := flag.NewFlagSet("sheet", flag.ContinueOnError)
	portName := flags.String("port", "", "USB-порт BtWriter; без порта только проверка файла")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 1 {
		return errors.New("sheet [-port COM3] путь-к-файлу.plottery.json")
	}
	job, err := loadSheet(flags.Arg(0))
	if err != nil {
		return err
	}
	points := 0
	for _, stroke := range job.Strokes {
		points += len(stroke)
	}
	fmt.Printf("Задание проверено: %d штрихов, %d точек.\n", len(job.Strokes), points)
	if *portName == "" {
		return nil
	}
	ctx, done := signal.NotifyContext(context.Background(), os.Interrupt)
	defer done()
	port, err := openController(*portName)
	if err != nil {
		return err
	}
	defer port.Close()
	s, err := bindSheet(ctx, port)
	if err != nil {
		return err
	}
	s.penSetting, err = penSettingFor(*portName)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Сохранение хода ручки недоступно в этом сеансе: %v\n", err)
	}
	return sheetConsole(s, job, os.Stdin, os.Stdout)
}
