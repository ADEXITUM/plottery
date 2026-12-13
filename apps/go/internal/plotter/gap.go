package plotter

import (
	"context"
	"fmt"
	"io"
	"math"
	"strconv"
	"strings"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

// Every move is completed before asking for the next observation. Stopping at
// a suspect location leaves the transport height and XY as they are.
func gapConsole(s *sheetSession, job *sheet.Job, in io.Reader, out io.Writer) error {
	ctx, cancel := context.WithCancel(s.ctx)
	defer cancel()
	lines := operatorLines(ctx, in)
	read := func() (string, error) {
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case line, ok := <-lines:
			if !ok {
				return "", io.EOF
			}
			return line, nil
		}
	}
	fmt.Fprint(out, "Маршрут от парковки:")
	for _, line := range job.Strokes {
		fmt.Fprintf(out, " (%.1f, %.1f)", line[0].X, line[0].Y)
	}
	fmt.Fprintln(out, " → парковка")
	fmt.Fprintln(out, cornerPrompt)
	fmt.Fprintf(out, "Если ручка уже в парковке и готова к подъёму на %.1f мм, введите N. Enter — выход.\n", math.Abs(s.lift))
	answer, err := read()
	if err != nil || answer == "" {
		return err
	}
	point, isCorner, err := s.corners.resolve(answer)
	if err != nil {
		return err
	}
	if isCorner {
		if err = cornerEntry(job.Clip, point); err != nil {
			return err
		}
		if err = s.corners.checkJob(job); err != nil {
			return err
		}
		fmt.Fprintf(out, "Поднять ручку в этом углу на %.1f мм? 1 — начать, Enter — выход.\n", math.Abs(s.lift))
		if answer, err = read(); err != nil || answer != "1" {
			return err
		}
	} else if strings.EqualFold(answer, "N") || answer == "1" {
		point = sheet.NotebookPark
	} else {
		return fmt.Errorf("неизвестное положение ручки")
	}
	origin := motion.Origin{Grid: point, Work: s.current}
	move := func(target grbl.Position, feed int) error {
		if e := s.checkPosition(); e != nil {
			return e
		}
		return s.move(target, feed)
	}
	if err = move(origin.Target(point, s.lift), touchFeed); err != nil {
		return err
	}
	fmt.Fprintln(out, "Ручка поднялась. Если ход был свободным и путь к первой точке открыт, введите 1. Другой ввод завершает пробу на месте.")
	answer, err = read()
	if err != nil || answer != "1" {
		return err
	}
	for i, stroke := range job.Strokes {
		p := stroke[0]
		fmt.Fprintf(out, "Точка %d/%d · X %.1f Y %.1f\n", i+1, len(job.Strokes), p.X, p.Y)
		if err = move(origin.Target(p, s.lift), s.travelFeed); err != nil {
			return err
		}
		fmt.Fprintln(out, "Оцените зазор сбоку. Уберите руки с пути. Число в мм или + (просвет виден) продолжает пробу. 0, Enter или описание зацепа завершает её на месте.")
		answer, err = read()
		if err != nil {
			return err
		}
		fmt.Fprintf(out, "Наблюдение: %q\n", answer)
		if answer != "+" {
			gap, e := strconv.ParseFloat(strings.ReplaceAll(answer, ",", "."), 64)
			if e != nil || math.IsNaN(gap) || math.IsInf(gap, 0) || gap <= 0 {
				fmt.Fprintln(out, "Проба завершена в этой точке. Перед следующим запуском заново выставьте исходное положение и высоту.")
				return nil
			}
		}
	}
	if err = move(origin.Target(sheet.NotebookPark, s.lift), s.travelFeed); err != nil {
		return err
	}
	if err = move(origin.Target(sheet.NotebookPark, 0), touchFeed); err != nil {
		return err
	}
	fmt.Fprintln(out, "Проверка пройдена, ручка в парковке X30 Y30 на исходной поднятой высоте.")
	return nil
}
