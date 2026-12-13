package main

import (
	"plottery.local/agent/internal/grbl"

	"plottery.local/agent/internal/sheet"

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
	powerOn bool
	*trialSession
	current        grbl.Position
	cancelledMoves []sheetBlock // transmitted path remaining at a controlled interruption
	travelFeed     int
	writeFeed      int
	zFeed          int
	lift           float64
	penSetting     penSetting
	liftSetting    penSetting
	scenario       bool
	corners        cornerProfile
}

func validXYFeed(v float64) bool {
	return v >= 1 && v <= 5000 && v == math.Trunc(v)
}

func parseSheetFeeds(raw string) (travel, writing, z int, err error) {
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
	var r grbl.Report
	if err := grbl.Probe(port, &r); err != nil {
		return nil, err
	}
	if r.State != "Idle" {
		return nil, fmt.Errorf("контроллер сообщает %s; движение не начато", r.State)
	}
	if r.Build != "1.3a.20221114:" || r.Machine != "" && r.Machine != "BtWriter" {
		return nil, errors.New("для ручного режима требуется контроллер с прошивкой 1.3a.20221114")
	}
	pins := ""
	if strings.Contains(strings.TrimSuffix(r.Status, ">")+"|", "|Pn:XY|") {
		pins = "XY"
	}
	st, err := grbl.ParseStatus(r.Status, pins)
	if err != nil {
		return nil, err
	}
	if st.Frame != "WPos" || st.State != "Idle" {
		return nil, errors.New("ожидались Idle и рабочие координаты WPos")
	}
	s := &trialSession{port: port, ctx: ctx, reader: grbl.Reader{Port: port}, expectedPins: pins}
	if err = s.checkSettings(true, true); err != nil {
		return nil, err
	}
	bound := &sheetSession{trialSession: s, powerOn: r.PowerOn, current: st.Pos, travelFeed: 3000, writeFeed: 1800, zFeed: penFeed}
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
	path := sheetPath{last: s.current}
	path.move(target, speed)
	return s.stream(path, nil)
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

func sameOpenSpread(left, right *sheet.Job) bool {
	return left != nil && right != nil && left.Face == "lower" && right.Face == "upper" && left.Clip == right.Clip &&
		len(left.Paper) == 2 && len(right.Paper) == 2 && math.Abs(left.Paper[0].X-right.Paper[0].X) <= sheet.Tolerance &&
		math.Abs(left.Paper[1].X-right.Paper[1].X) <= sheet.Tolerance && math.Abs(left.Paper[0].Y-right.Paper[1].Y) <= sheet.Tolerance
}

func pageChangeInstruction(previous, next *sheet.Job) string {
	if sameOpenSpread(previous, next) {
		return "Оставьте разворот на месте. Следующая страница — на верхней половине стола."
	}
	if sameOpenSpread(next, previous) {
		return "Перелистните один лист. Совместите сгиб и линию клеток с метками. Следующая страница — на нижней половине стола."
	}
	switch next.Face {
	case "upper":
		return "Подготовьте свободную верхнюю половину по меткам."
	case "lower":
		return "Подготовьте свободную нижнюю половину по меткам."
	case "upright-left":
		return "Уложите левую страницу А4 по сетке, свободную половину положите на опору справа."
	case "upright-right":
		return "Уложите правую страницу А4 по сетке, свободную половину положите на опору слева."
	default:
		return "Уложите следующий лист по меткам."
	}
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

func scenarioAction(ask func(string) (string, error), out io.Writer, atStop bool, depth float64) (string, error) {
	for {
		menu := "\nK — показать, где начнётся первый штрих, поднятой ручкой"
		if !atStop {
			menu += "\nV — пройти весь рисунок в воздухе"
			if depth != 0 {
				menu += fmt.Sprintf("\nP — писать чернилами (ход %g мм)", depth)
			} else {
				menu += "\nДля письма проверьте касание в настройках."
			}
			menu += "\nS — настройки пера и скорости"
		}
		key, err := ask(menu + "\n0 или Enter — вернуться к выбору сценария")
		if err != nil {
			return "", err
		}
		switch strings.ToUpper(key) {
		case "", "0":
			return "0", nil
		case "K", "К":
			return "5", nil
		case "V", "В":
			if !atStop {
				return "2", nil
			}
		case "P", "П":
			if !atStop && depth != 0 {
				return "3", nil
			}
		case "S", "С":
			if atStop {
				break
			}
			option, err := ask("Настройки\n1 — проверить касание на месте\n4 — провести пробную линию 10 мм\n7 — задать ход письма\n+ или - — изменить нажим на 0,3 мм\nH — проверить дополнительный подъём\nB — изменить высоту поднятой ручки\n6 — изменить скорости\n8 — парковка X30 Y30\nEnter — назад")
			if err != nil {
				return "", err
			}
			switch strings.ToUpper(option) {
			case "1", "4", "7", "+", "-", "H", "B", "6", "8":
				return strings.ToUpper(option), nil
			case "", "0":
				continue
			}
		}
		fmt.Fprintln(out, "Сценарий уже выбран. Введите букву из меню.")
	}
}

func sheetConsole(s *sheetSession, job *sheet.Job, input io.Reader, out io.Writer, following ...*sheet.Job) error {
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
	prompt := cornerPrompt
	if !s.corners.valid() {
		prompt += "\nНастроен верхний правый (ВП / TR)."
	}
	answer, err := ask(prompt + "\nЕсли уже в парковке — N. Также доступны T и X,Y. Enter — выход.")
	if err != nil || answer == "" {
		return err
	}
	point, fromCorner, err := s.corners.resolve(answer)
	if err != nil {
		return err
	}
	if strings.EqualFold(answer, "n") {
		point = sheet.NotebookPark
	} else if strings.EqualFold(answer, "t") {
		point = sheet.NotebookTop
	} else if !fromCorner {
		xy, err := grbl.Numbers(answer, 2)
		if err != nil {
			return err
		}
		point = sheet.Point{X: xy[0], Y: xy[1]}
	}
	origin := sheetOrigin{grid: point, work: s.current}
	fromCorner = fromCorner || point == sheet.UpperRightStop
	paired := s.scenario && len(following) == 1
	atCorner := func() bool { return fromCorner && origin.grid == point }
	if fromCorner {
		if err = cornerEntry(job.Clip, point); err != nil {
			return err
		}
		if err = s.corners.checkJob(job); err != nil {
			return err
		}
		if paired {
			if err = s.corners.checkJob(following[0]); err != nil {
				return err
			}
		}
	} else if !job.Clip.Allows(point) {
		return errors.New("точка привязки попала за границу, на подставку или на зажим")
	}
	fmt.Fprintf(out, "Привязано: сетка %.1f, %.1f мм. Ctrl+C останавливает задание.\n", point.X, point.Y)
	total, currentPage := len(following)+1, 1
	progress := func(page, count int) func(int) {
		return func(i int) {
			if i%10 == 0 || i == count {
				if total > 1 {
					fmt.Fprintf(out, "Страница %d/%d · ", page, total)
				}
				fmt.Fprintf(out, "Передано штрихов %d/%d\n", i, count)
			}
		}
	}
	baseSetting := s.penSetting
	depth := s.loadPageCalibration(baseSetting, job.Face, out)
	var referenceShift float64
	finishedCurrent := false
	loadNext := func(next *sheet.Job) error {
		switch {
		case atCorner():
			if err := cornerEntry(next.Clip, point); err != nil {
				return err
			}
		case !next.Clip.Allows(origin.grid):
			return errors.New("текущая точка привязки перекрыта новым зажимом")
		}
		if fromCorner {
			if err := s.corners.checkJob(next); err != nil {
				return err
			}
		}
		var previous *sheet.Job
		if finishedCurrent {
			previous = job
		}
		fmt.Fprintln(out, pageChangeInstruction(previous, next))
		if next.Face != job.Face {
			depth = s.loadPageCalibration(baseSetting, next.Face, out)
		}
		job = next
		finishedCurrent = false
		printSheetInfo(out, job)
		return nil
	}
	for {
		if total > 1 {
			fmt.Fprintf(out, "Очередь — страница %d из %d.\n", currentPage, total)
		}
		var action string
		if s.scenario {
			action, err = scenarioAction(ask, out, atCorner() && job.Home == nil, depth)
		} else {
			message := "1 — проба Z на месте, 2 — пройти задание поднятой ручкой, 4 — пробная линия 10 мм, 5 — подъехать поднятой ручкой к первому штриху задания, 0 — выход"
			if atCorner() {
				start := job.Strokes[0][0]
				message = fmt.Sprintf("5 — въехать с упора поднятой ручкой к X %.2f, Y %.2f мм. Проверьте просвет над краем бумаги по пути. 0 — выход.", start.X, start.Y)
			}
			if !atCorner() {
				message += "; 9 — показать рамку штрихов поднятой ручкой"
				message += "; 7 — сохранить или изменить ход ручки"
				if depth != 0 {
					message += fmt.Sprintf("; 3 — написать лист с ходом %g мм (та же установка ручки и бумаги)", depth)
					message += "; + или - — сильнее или слабее на 0,3 мм"
				}
			}
			if origin.grid != sheet.NotebookPark && job.Clip.Allows(sheet.NotebookPark) {
				message += "; 8 — припарковать поднятую ручку на X30 Y30"
			}
			if !fromCorner && job.Clip.Allows(sheet.NotebookTop) {
				message += fmt.Sprintf("; T — к верху тетради X%g Y%g", sheet.NotebookTop.X, sheet.NotebookTop.Y)
			}
			message += fmt.Sprintf("; B — установить обычную высоту под поднятым держателем; H — проверить дополнительный подъём (%g мм); 6 — скорости переезда, письма и Z (%d, %d, %d); M — максимум XY 5000, Z 8000", s.lift, s.travelFeed, s.writeFeed, s.zFeed)
			if total == 1 {
				message += "; L — следующий лист"
			}
			action, err = ask(message)
		}
		if err != nil || action == "0" || action == "" {
			return err
		}
		action = strings.ToUpper(action)
		cornerRun := s.scenario && job.Home != nil && (action == "2" || action == "3")
		if atCorner() && !cornerRun && action != "5" && action != "6" && action != "8" && action != "L" && action != "H" && action != "M" {
			fmt.Fprintln(out, "Сначала подведите поднятую ручку к первому штриху.")
			continue
		}
		if err = s.checkPosition(); err != nil {
			return err
		}
		switch action {
		case "B":
			raw, e := ask("Сдвиг Z в сторону бумаги от текущей поднятой позиции, мм со знаком (0.1…5). После сдвига кончик должен остаться над листом. Старые настройки касания и подъёма будут сброшены. Enter — отмена.")
			if e != nil {
				return e
			}
			if raw == "" {
				continue
			}
			shift, e := parsePenTravel(raw, 5)
			if e != nil {
				fmt.Fprintln(out, e)
				continue
			}
			for _, face := range sheet.PaperFaces {
				if e = baseSetting.forFace(face).save(0); e != nil {
					return e
				}
			}
			if e = s.liftSetting.save(0); e != nil {
				return e
			}
			depth, s.lift = 0, 0
			if e = s.move(origin.target(origin.grid, shift), touchFeed); e != nil {
				return e
			}
			origin.work = s.current
			referenceShift = shift
			fmt.Fprintf(out, "Обычная высота WPos Z %.3f. Проверьте ход H и касание.\n", s.current[2])
		case "H":
			direction := depth
			if direction == 0 {
				direction = referenceShift
			}
			if direction == 0 {
				fmt.Fprintln(out, "Сначала укажите проверенный ход письма, чтобы определить направление подъёма.")
				continue
			}
			raw, e := ask("Сколько мм свободно вверх от обычного поднятого положения? Введите положительную величину 0.1…5. Каретка поднимет ручку на месте. 0 — снять настройку, Enter — отмена.")
			if e != nil {
				return e
			}
			if raw == "" {
				continue
			}
			if raw == "0" {
				if e = s.liftSetting.save(0); e != nil {
					return e
				}
				s.lift = 0
				continue
			}
			extra, e := parsePenTravel(raw, 5)
			if e != nil || extra <= 0 {
				fmt.Fprintln(out, "Укажите величину от 0.1 до 5 мм.")
				continue
			}
			lift := -math.Copysign(extra, direction)
			if e = s.liftSetting.save(0); e != nil {
				return e
			}
			s.lift = 0
			if e = s.move(origin.target(origin.grid, lift), touchFeed); e != nil {
				return e
			}
			ok, answerErr := ask("Ручка поднялась свободно? 1 — сохранить и вернуть на обычную высоту. Enter — вернуть без сохранения. При стуке введите ! для выхода на месте.")
			if answerErr != nil {
				return answerErr
			}
			if ok == "!" {
				return errors.New("проба прервана на месте. Проверьте фактическую высоту перед новой привязкой")
			}
			if e = s.move(origin.work, touchFeed); e != nil {
				return e
			}
			if ok == "1" {
				if e = s.liftSetting.save(lift); e != nil {
					return e
				}
				s.lift = lift
			}
		case "M":
			s.travelFeed, s.writeFeed, s.zFeed = 5000, 5000, 8000
		case "L":
			if total > 1 {
				fmt.Fprintln(out, "Следующее задание откроется после завершения этой страницы.")
				continue
			}
			path, err := ask("Введите путь к следующему файлу .plottery.json или перетащите его в это окно. После открытия проверьте сторону и укладку по меткам. Enter — отмена.")
			if err != nil {
				return err
			}
			if path == "" {
				continue
			}
			next, err := sheet.Load(strings.Trim(path, "\""))
			if err == nil {
				err = loadNext(next)
			}
			if err != nil {
				fmt.Fprintf(out, "Остаётся прежнее задание. Новый лист не открыт: %v\n", err)
				continue
			}
			fmt.Fprintf(out, "Открыт лист %s. Привязка X %.1f Y %.1f.\n", path, origin.grid.X, origin.grid.Y)
		case "8", "T":
			park := sheet.NotebookPark
			if action == "T" {
				if fromCorner {
					fmt.Fprintln(out, "С этой привязкой верхний упор на Y22.")
					continue
				}
				park = sheet.NotebookTop
			}
			if !job.Clip.Allows(park) || (fromCorner && !s.corners.inside(park)) {
				fmt.Fprintln(out, "Точка парковки перекрыта зажимом.")
				continue
			}
			if err = s.travelTo(origin.target(park, 0)); err != nil {
				return err
			}
			origin = sheetOrigin{grid: park, work: s.current}
			fmt.Fprintf(out, "Парковка X%g Y%g. Каретка вернётся сюда после письма.\n", park.X, park.Y)
		case "9":
			lo, hi := job.InkBounds()
			frame := sheet.Job{Clip: job.Clip, Strokes: [][]sheet.Point{{lo, {X: hi.X, Y: lo.Y}, hi, {X: lo.X, Y: hi.Y}, lo}}}
			if err = s.follow(&frame, origin, 0, nil); err != nil {
				return err
			}
			fmt.Fprintln(out, "Рамка пройдена. Каретка вернулась в точку привязки.")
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
			if s.lift*d >= 0 {
				s.lift = 0
				if err = s.liftSetting.save(0); err != nil {
					return err
				}
			}
		case "+", "-", "−":
			if depth == 0 {
				fmt.Fprintln(out, "Сначала проверьте касание на этой стороне.")
				continue
			}
			adjust := -.3
			if action == "+" {
				adjust = .3
			}
			magnitude := math.Round((math.Abs(depth)+adjust)*1000) / 1000
			if magnitude < .1 || magnitude > 10 {
				fmt.Fprintln(out, "Ход выходит за диапазон 0,1–10 мм. Сохранено предыдущее значение.")
				continue
			}
			nextDepth := math.Copysign(magnitude, depth)
			if err = s.penSetting.save(nextDepth); err != nil {
				return err
			}
			depth = nextDepth
			fmt.Fprintf(out, "Ход для этой стороны %g мм. Каретка на месте.\n", depth)
		case "6":
			raw, err := ask(fmt.Sprintf("Введите скорости переезда, письма и, по желанию, Z в мм/мин через запятую. Например, 5000,5000,1200. При двух числах Z = %d. Enter — оставить текущие.", penFeed))
			if err != nil {
				return err
			}
			if raw == "" {
				continue
			}
			travel, writing, z, err := parseSheetFeeds(raw)
			if err != nil {
				fmt.Fprintln(out, err)
				continue
			}
			s.travelFeed, s.writeFeed, s.zFeed = travel, writing, z
		case "5":
			start := job.Strokes[0][0] // loadSheet validated every point and the pen-up travel area.
			if err = s.travelTo(origin.target(start, 0)); err != nil {
				return err
			}
			origin = sheetOrigin{grid: start, work: s.current}
			fmt.Fprintf(out, "У первого штриха. Точка привязки теперь X %.2f, Y %.2f мм по сетке.\n", start.X, start.Y)
		case "1", "4":
			startKey := "5"
			if s.scenario {
				startKey = "K"
			}
			lineEnd := sheet.Point{X: origin.grid.X + 10, Y: origin.grid.Y}
			direction := "вправо"
			if (job.Face == "upper" || job.Face == "lower") && !job.UprightHatch {
				lineEnd = sheet.Point{X: origin.grid.X, Y: origin.grid.Y - 10}
				direction = "к меньшему Y вдоль строки"
			}
			if !job.OnPaper(origin.grid) {
				fmt.Fprintf(out, "Точка касания вне листа. Подведите ручку к первому штриху командой %s.\n", startKey)
				continue
			}
			instruction := "После ввода держатель пройдёт этот ход и вернётся."
			if action == "4" {
				if !job.OnPaper(lineEnd) {
					fmt.Fprintf(out, "Пробная линия выходит за край листа. Подведите ручку к первому штриху командой %s.\n", startKey)
					continue
				}
				if !job.Clip.Allows(lineEnd) || (fromCorner && !s.corners.inside(lineEnd)) {
					fmt.Fprintf(out, "Для линии требуется 10 мм свободной рабочей зоны %s от точки привязки.\n", direction)
					continue
				}
				instruction = fmt.Sprintf("Проверьте, что под кончиком и на 10 мм %s лежит бумага. Ручка проведёт линию, поднимется и вернётся.", direction)
			}
			raw, err := ask(instruction + " Введите ход Z со знаком в мм от поднятой ручки (0.1…10 по модулю, направление по настройке «Пера»). Enter — отмена.")
			if err != nil {
				return err
			}
			if raw == "" {
				continue
			}
			d, err := parsePenDepth(raw)
			if err != nil {
				fmt.Fprintln(out, err)
				continue
			}
			if err = s.checkPosition(); err != nil {
				return err
			}
			if err = s.penSetting.save(0); err != nil {
				return err
			}
			depth = 0
			if s.lift*d >= 0 {
				s.lift = 0
				if err = s.liftSetting.save(0); err != nil {
					return err
				}
			}
			confirmation := "Касание лёгкое, после возврата кончик над бумагой? 1 — да, Enter — повторить настройку."
			if action == "4" {
				line := sheet.Job{Clip: job.Clip, Strokes: [][]sheet.Point{{origin.grid, lineEnd}}}
				if err = s.follow(&line, origin, d, func(int) {}); err != nil {
					return err
				}
				confirmation = "На бумаге сплошная линия 10 мм без продавливания, ручка поднялась один раз и вернулась без стука? 1 — да, Enter — повторить настройку."
			} else {
				path := sheetPath{last: s.current}
				path.move(origin.target(origin.grid, d), touchFeed)
				path.move(origin.work, touchFeed)
				if err = s.stream(path, nil); err != nil {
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
			var rightDepth float64
			if action == "3" {
				if depth == 0 {
					fmt.Fprintln(out, "Сначала проверьте касание.")
					continue
				}
				down = depth
				if s.liftSetting != "" && s.lift == 0 {
					if s.scenario {
						fmt.Fprintln(out, "Перед письмом откройте S и выберите H для проверки дополнительного подъёма.")
					} else {
						fmt.Fprintln(out, "Перед письмом проверьте дополнительный подъём пунктом H. Он используется на дальних переездах и при возврате.")
					}
					continue
				}
				if paired {
					rightDepth, err = baseSetting.forFace(following[0].Face).load()
					if err != nil || rightDepth == 0 || s.lift*rightDepth >= 0 {
						fmt.Fprintln(out, "Для правой страницы проверьте касание и подъём через «Пробу пера». Обе страницы ждут запуска.")
						continue
					}
				}
			}
			if (action == "3" || atCorner() || paired) && job.Home != nil && origin.grid != *job.Home {
				if err = s.travelTo(origin.target(*job.Home, 0)); err != nil {
					return err
				}
				origin = sheetOrigin{grid: *job.Home, work: s.current}
			}
			started := time.Now()
			if paired && job.UprightHatch {
				if err = s.runUprightHatch(job, following[0], origin, down, rightDepth, ask, out); err != nil {
					return err
				}
				return nil
			}
			if err = s.follow(job, origin, down, progress(currentPage, len(job.Strokes))); err != nil {
				return err
			}
			if paired {
				right := following[0]
				fmt.Fprintln(out, "Левая страница пройдена. Переход к правой.")
				if err = s.follow(right, origin, rightDepth, progress(2, len(right.Strokes))); err != nil {
					return err
				}
			}
			if s.scenario {
				if down == 0 {
					fmt.Fprintf(out, "Прогон в воздухе завершён. Ручка поднята на X%.1f Y%.1f.\n", origin.grid.X, origin.grid.Y)
					continue
				}
				fmt.Fprintf(out, "Письмо завершено. Ручка поднята на X%.1f Y%.1f.\n", origin.grid.X, origin.grid.Y)
				return nil
			}
			fmt.Fprintf(out, "Лист пройден за %s. Каретка вернулась в точку привязки.\n", time.Since(started).Round(time.Second))
			if action == "3" {
				finishedCurrent = true
			}
			if action == "3" && total > 1 {
				if currentPage == total {
					fmt.Fprintln(out, "Очередь завершена. Ручка поднята.")
					return nil
				}
				if err = loadNext(following[currentPage-1]); err != nil {
					return err
				}
				currentPage++
				fmt.Fprintln(out, "Ручка поднята. Когда бумага готова и касание проверено, выберите 3 для начала страницы.")
			}
		default:
			fmt.Fprintln(out, "Выберите пункт меню.")
		}
	}
}

func sheetCommand(args []string) error {
	flags := flag.NewFlagSet("sheet", flag.ContinueOnError)
	portName := flags.String("port", "", "USB-порт плоттера (без порта только проверка файла)")
	gap := flags.Bool("gap", false, "пошаговая проверка просвета поднятой ручкой")
	scenario := flags.Bool("scenario", false, "короткое меню пробы на странице или на открытом развороте")
	feeds := flags.String("feeds", "", "скорости переезда, письма и Z в мм/мин")
	if err := flags.Parse(args); err != nil {
		return err
	}
	var travel, writing, z int
	if *feeds != "" {
		var err error
		travel, writing, z, err = parseSheetFeeds(*feeds)
		if err != nil {
			return err
		}
	}
	if flags.NArg() == 0 {
		return errors.New("sheet [-port COM3] лист.plottery.json [следующий лист.plottery.json ...]")
	}
	if *gap && flags.NArg() != 1 {
		return errors.New("для проверки просвета нужен один файл точек")
	}
	if *scenario && (flags.NArg() > 2 || *gap) {
		return errors.New("для сценария нужен один лист или две страницы одного открытого разворота")
	}
	jobs := make([]*sheet.Job, 0, flags.NArg())
	for i, path := range flags.Args() {
		job, err := sheet.Load(path)
		if err != nil {
			return fmt.Errorf("%s: %w", path, err)
		}
		jobs = append(jobs, job)
		if *gap {
			if job.Version != 2 || job.Home == nil || *job.Home != sheet.NotebookPark {
				return errors.New("для пробы нужна парковка X30 Y30")
			}
			for _, line := range job.Strokes {
				if len(line) != 1 {
					return errors.New("в проверке просвета каждый штрих должен быть одной точкой")
				}
			}
		}
		if flags.NArg() > 1 {
			fmt.Fprintf(os.Stdout, "Задание %d из %d — %s\n", i+1, flags.NArg(), path)
		}
		if job.UprightHatch {
			if !*scenario || flags.NArg() != 2 {
				return errors.New("для этой пробы выберите штриховку разворота в run.cmd")
			}
			fmt.Fprintln(os.Stdout, "Верх страницы направлен к верху стола. Сначала область письма, затем весь лист с полями.")
		} else if *scenario && len(job.Paper) == 2 && (job.Face == "upper" || job.Face == "lower") {
			lo, hi := job.InkBounds()
			fmt.Printf("Первый штрих в %.1f мм от левого края страницы. Свободно до чернил слева %.1f мм, справа %.1f мм.\n", job.Paper[1].Y-job.Strokes[0][0].Y, job.Paper[1].Y-hi.Y, lo.Y-job.Paper[0].Y)
		} else {
			printSheetInfo(os.Stdout, job)
		}
	}
	if *scenario && len(jobs) == 2 {
		left, right := jobs[0], jobs[1]
		if left.UprightHatch || right.UprightHatch {
			if !uprightHatchPair(left, right) {
				return errors.New("для этой пробы нужны левая и правая страницы с общей отметкой укладки и парковкой")
			}
		} else if !sameOpenSpread(left, right) || left.Home == nil || right.Home == nil || *left.Home != *right.Home {
			return errors.New("непрерывный прогон требует сначала левую, затем правую страницу с общим сгибом и парковкой")
		}
	}
	if *portName == "" {
		return nil
	}
	ctx, done := signal.NotifyContext(context.Background(), os.Interrupt)
	defer done()
	port, err := openMovementController(*portName)
	if err != nil {
		return err
	}
	defer port.Close()
	s, err := bindSheet(ctx, port)
	if err != nil {
		return err
	}
	if *feeds != "" {
		s.travelFeed, s.writeFeed, s.zFeed = travel, writing, z
	}
	s.scenario = *scenario
	s.corners, _, err = loadCorners(*portName)
	if err != nil {
		return err
	}
	s.penSetting, err = penSettingFor(*portName)
	if err == nil {
		s.liftSetting = penSetting(strings.TrimSuffix(string(s.penSetting), ".depth-mm") + ".lift-mm")
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "Сохранение хода ручки недоступно в этом сеансе: %v\n", err)
	}
	if *gap {
		if err != nil {
			return err
		}
		log, e := os.CreateTemp(".", "gap-*.txt")
		if e != nil {
			return e
		}
		defer log.Close()
		fmt.Println("Журнал опыта:", log.Name())
		out := io.MultiWriter(os.Stdout, log)
		fmt.Fprintln(out, time.Now().Format(time.RFC3339), *portName, flags.Arg(0))
		depth := s.loadPageCalibration(s.penSetting, jobs[0].Face, out)
		if depth*s.lift >= 0 {
			return errors.New("для этой стороны требуется ранее проверенный дополнительный подъём")
		}
		e = gapConsole(s, jobs[0], os.Stdin, out)
		if e != nil {
			fmt.Fprintln(log, e)
		}
		return e
	}
	return sheetConsole(s, jobs[0], os.Stdin, os.Stdout, jobs[1:]...)
}
