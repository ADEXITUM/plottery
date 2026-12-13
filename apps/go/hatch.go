package main

import (
	"plottery.local/agent/internal/sheet"

	"fmt"
	"io"
	"strings"
)

func uprightHatchPair(left, right *sheet.Job) bool {
	return left.UprightHatch && right.UprightHatch && left.Face == "lower" && right.Face == "upper" &&
		len(left.Strokes) == 2 && len(right.Strokes) == 2 && left.Clip == right.Clip &&
		len(left.Paper) == 2 && len(right.Paper) == 2 && left.Paper[0] == right.Paper[0] && left.Paper[1].Y == right.Paper[1].Y &&
		left.Home != nil && right.Home != nil && *left.Home == *right.Home && left.Home.Y < left.Paper[0].Y
}

// One binding and one open spread. Visit the right page twice consecutively
// so both writing areas can be inspected before any stroke enters a margin.
func (s *sheetSession) runUprightHatch(left, right *sheet.Job, park sheetOrigin, leftDepth, rightDepth float64, ask func(string) (string, error), out io.Writer) error {
	steps := []struct {
		job         *sheet.Job
		index       int
		depth       float64
		label       string
		instruction string
	}{
		{left, 0, leftDepth, "Левая страница · область письма", ""},
		{right, 0, rightDepth, "Правая страница · область письма", "Сдвиньте тот же разворот. Совместите верхний левый угол ПРАВОЙ страницы с отметкой укладки."},
		{right, 1, rightDepth, "Правая страница · вся страница", "Обе области письма пройдены. Осмотрите их. Оставьте правую страницу на месте для прохода по полям."},
		{left, 1, leftDepth, "Левая страница · вся страница", "Верните верхний левый угол ЛЕВОЙ страницы на отметку укладки."},
	}
	for _, step := range steps {
		stroke := step.job.Strokes[step.index]
		if step.instruction != "" {
			fmt.Fprintf(out, "Ручка поднята в парковке. %s Отметка X%g Y%g.\n", step.instruction, step.job.Paper[0].X, step.job.Paper[0].Y)
			for {
				answer, err := ask("1 — продолжить, K — показать начало поднятой ручкой, Enter или 0 — закончить пробу")
				if err != nil {
					return err
				}
				if err = s.checkPosition(); err != nil {
					return err
				}
				switch strings.ToUpper(answer) {
				case "", "0", "1":
					if err = s.travelTo(park.work); err != nil {
						return err
					}
					if answer != "1" {
						return nil
					}
				case "K", "К":
					if err = s.travelTo(park.target(stroke[0], 0)); err != nil {
						return err
					}
					fmt.Fprintln(out, "Кончик у начала следующего штриха.")
					continue
				default:
					continue
				}
				break
			}
		}
		fmt.Fprintln(out, step.label)
		pass := *step.job
		pass.Strokes = [][]sheet.Point{stroke}
		if err := s.follow(&pass, park, step.depth, nil); err != nil {
			return err
		}
	}
	fmt.Fprintln(out, "Оба прохода завершены. Ручка поднята в парковке.")
	return nil
}
