// Package cli parses arguments and validates files before opening a device.
package cli

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"sort"

	"go.bug.st/serial"
	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/plotter"
)

func diagnose(name string) error {
	port, err := grbl.Open(name)
	if err != nil {
		return err
	}
	defer port.Close()
	result := grbl.Report{Port: name, Baud: grbl.Baud}
	if err = grbl.Probe(port, &result); err != nil {
		return err
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	return enc.Encode(result)
}

// Run dispatches a single invocation. No global flags or port are shared between calls.
func Run(args []string) error {
	if len(args) > 0 {
		switch args[0] {
		case "corners":
			return cornersCommand(args[1:])
		case "manual":
			return manualCommand(args[1:])
		case "sheet":
			return sheetCommand(args[1:])
		}
	}
	flags := flag.NewFlagSet("plottery", flag.ContinueOnError)
	name := flags.String("port", "", "порт плоттера, например COM3")
	list := flags.Bool("list", false, "показать последовательные порты")
	var trial plotter.TrialOptions
	flags.StringVar(&trial.Name, "trial", "", "проба без пера: x, y или square")
	flags.StringVar(&trial.Start, "start", "", "измеренная позиция на сетке в мм от левого верхнего угла, X,Y")
	flags.StringVar(&trial.Edge, "clip-edge", "", "край зажима: none (по умолчанию), left, top, bottom, right или unknown")
	flags.Float64Var(&trial.Depth, "clip-depth", 0, "глубина зажима в мм, по умолчанию 23")
	flags.StringVar(&trial.Observed, "observed-status", "", "проверить сохранённый отчёт GRBL без подключения")
	flags.BoolVar(&trial.Execute, "execute", false, "выполнить выбранную пробу на явном порту")
	flags.BoolVar(&trial.PenOut, "pen-out", false, "подтверждаю, что перо физически снято")
	flags.BoolVar(&trial.BtWriterCenter, "btwriter-center", false, "наблюдаемая проба одной оси в центре стола при стабильном Pn:XY")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if trial != (plotter.TrialOptions{}) {
		if flags.NArg() != 0 || *list {
			return errors.New("параметры пробы несовместимы с другими режимами")
		}
		return trial.Run(*name)
	}
	if flags.NArg() != 0 || (*list && *name != "") || (!*list && *name == "") {
		return errors.New("укажите -list или -port COM3")
	}
	if *list {
		ports, err := serial.GetPortsList()
		if err != nil {
			return err
		}
		sort.Strings(ports)
		for _, port := range ports {
			fmt.Println(port)
		}
		return nil
	}
	return diagnose(*name)
}
