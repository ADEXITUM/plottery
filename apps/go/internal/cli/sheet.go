package cli

import (
	"errors"
	"flag"
	"fmt"
	"os"

	"plottery.local/agent/internal/plotter"
	"plottery.local/agent/internal/sheet"
)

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
		travel, writing, z, err = plotter.ParseSheetFeeds(*feeds)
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
			plotter.PrintSheetInfo(os.Stdout, job)
		}
	}
	if *scenario && len(jobs) == 2 {
		left, right := jobs[0], jobs[1]
		if left.UprightHatch || right.UprightHatch {
			if !sheet.UprightHatchPair(left, right) {
				return errors.New("для этой пробы нужны левая и правая страницы с общей отметкой укладки и парковкой")
			}
		} else if !sheet.SameOpenSpread(left, right) || left.Home == nil || right.Home == nil || *left.Home != *right.Home {
			return errors.New("непрерывный прогон требует сначала левую, затем правую страницу с общим сгибом и парковкой")
		}
	}
	if *portName == "" {
		return nil
	}

	queue := plotter.Queue{Jobs: jobs, Travel: travel, Writing: writing, Vertical: z, Scenario: *scenario, Gap: *gap, Source: flags.Arg(0)}
	return queue.Run(*portName)
}
