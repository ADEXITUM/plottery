package plotter

import (
	"errors"
	"fmt"
	"io"
	"regexp"
	"runtime"
	"sort"
	"strings"

	"go.bug.st/serial"
	"go.bug.st/serial/enumerator"
	"plottery.local/agent/internal/grbl"
)

const simulatorName = "SIM"

var comName = regexp.MustCompile(`^COM[1-9][0-9]{0,2}$`)
var macSerialName = regexp.MustCompile(`^/dev/cu\.[A-Za-z0-9_-][A-Za-z0-9._-]*$`)

func savedPortName(name string) bool {
	return comName.MatchString(name) || macSerialName.MatchString(name)
}

type Port struct {
	Name  string `json:"name"`
	USB   bool   `json:"usb"`
	CH340 bool   `json:"ch340"`
}

func Ports() ([]Port, error) {
	names, err := serial.GetPortsList()
	if err != nil {
		return nil, err
	}
	// Read USB identifiers without opening a serial session.
	details, _ := enumerator.GetDetailedPortsList()
	ports := make(map[string]Port)
	for _, p := range details {
		ports[p.Name] = Port{p.Name, p.IsUSB, strings.EqualFold(p.VID, "1A86") && strings.EqualFold(p.PID, "7523")}
	}
	sort.Strings(names)
	result := make([]Port, 0, len(names))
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
