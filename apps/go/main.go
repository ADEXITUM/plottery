package main

import (
	"plottery.local/agent/internal/grbl"

	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"sort"

	"go.bug.st/serial"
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

func run() error {
	if len(os.Args) > 1 && os.Args[1] == "corners" {
		return cornersCommand(os.Args[2:])
	}
	if len(os.Args) > 1 && os.Args[1] == "manual" {
		return manualCommand(os.Args[2:])
	}
	if len(os.Args) > 1 && os.Args[1] == "sheet" {
		return sheetCommand(os.Args[2:])
	}
	name := flag.String("port", "", "порт плоттера, например COM3")
	list := flag.Bool("list", false, "показать последовательные порты")
	var trial trialOptions
	flag.StringVar(&trial.name, "trial", "", "проба без пера: x, y или square")
	flag.StringVar(&trial.start, "start", "", "измеренная позиция на сетке в мм от левого верхнего угла, X,Y")
	flag.StringVar(&trial.edge, "clip-edge", "", "край зажима: none (по умолчанию), left, top, bottom, right или unknown")
	flag.Float64Var(&trial.depth, "clip-depth", 0, "глубина зажима в мм, по умолчанию 23")
	flag.StringVar(&trial.observed, "observed-status", "", "проверить сохранённый отчёт GRBL без подключения")
	flag.BoolVar(&trial.execute, "execute", false, "выполнить выбранную пробу на явном порту")
	flag.BoolVar(&trial.penOut, "pen-out", false, "подтверждаю, что перо физически снято")
	flag.BoolVar(&trial.btwriterCenter, "btwriter-center", false, "наблюдаемая проба одной оси в центре стола при стабильном Pn:XY")
	flag.Parse()
	if trial != (trialOptions{}) {
		if flag.NArg() != 0 || *list {
			return errors.New("параметры пробы несовместимы с другими режимами")
		}
		return trial.run(*name)
	}
	if flag.NArg() != 0 || (*list && *name != "") || (!*list && *name == "") {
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
