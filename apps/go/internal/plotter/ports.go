package plotter

import (
	"errors"
	"io"
	"regexp"

	"plottery.local/agent/internal/grbl"
)

const simulatorName = "SIM"

var comName = regexp.MustCompile(`^COM[1-9][0-9]{0,2}$`)

func simulatorPort(name string) (io.ReadWriteCloser, error) {
	if name == simulatorName {
		port := newSimulator()
		port.pos = grbl.Position{-45, 35, 0}
		return port, nil
	}
	return nil, errors.New("выберите симулятор")
}
