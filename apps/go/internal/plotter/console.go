package plotter

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

type console struct {
	s                     *sheetSession
	ask                   func(string) (string, error)
	out                   io.Writer
	job                   *sheet.Job
	following             []*sheet.Job
	point                 sheet.Point
	origin                motion.Origin
	fromCorner, paired    bool
	currentPage, total    int
	baseSetting           penSetting
	depth, referenceShift float64
	finishedCurrent, done bool
}

func (c *console) atCorner() bool { return c.fromCorner && c.origin.Grid == c.point }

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
	origin := motion.Origin{Grid: point, Work: s.current}
	fromCorner = fromCorner || point == sheet.UpperRightStop
	paired := s.scenario && len(following) == 1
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

	c := console{s: s, ask: ask, out: out,
		job: job, following: following, currentPage: 1, total: len(following) + 1,
		point: point, origin: origin, fromCorner: fromCorner, paired: paired,
		baseSetting: s.penSetting,
	}
	c.depth = s.loadPageCalibration(c.baseSetting, job.Face, out)
	return c.run()
}

func (c *console) run() error {
	for !c.done {
		if c.total > 1 {
			fmt.Fprintf(c.out, "Очередь — страница %d из %d.\n", c.currentPage, c.total)
		}

		action, err := c.menu()
		if err != nil || action == "0" || action == "" {
			return err
		}
		action = strings.ToUpper(action)
		cornerRun := c.s.scenario && c.job.Home != nil && (action == "2" || action == "3")
		if c.atCorner() && !cornerRun && action != "5" && action != "6" && action != "8" && action != "L" && action != "H" && action != "M" {
			fmt.Fprintln(c.out, "Сначала подведите поднятую ручку к первому штриху.")
			continue
		}
		if err = c.s.checkPosition(); err != nil {
			return err
		}

		if err = c.dispatch(action); err != nil {
			return err
		}
	}
	return nil
}

func (c *console) dispatch(action string) error {
	switch action {
	case "B":
		return c.setHeight()
	case "H":
		return c.tryLift()
	case "L":
		return c.openFile()
	case "8", "T":
		return c.park(action)
	case "9":
		return c.outline()
	case "7":
		return c.saveDepth()
	case "+", "-", "−":
		return c.adjustDepth(action)
	case "6":
		return c.speeds()
	case "5":
		return c.firstStroke()
	case "1", "4":
		return c.probe(action)
	case "2", "3":
		return c.print(action)
	case "M":
		c.s.travelFeed, c.s.writeFeed, c.s.zFeed = 5000, 5000, 8000
	default:
		fmt.Fprintln(c.out, "Выберите пункт меню.")
	}

	return nil
}
