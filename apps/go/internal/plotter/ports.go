package plotter

import (
	"io"
	"regexp"

	"plottery.local/agent/internal/grbl"
)

const simulatorName = "SIM"

var comName = regexp.MustCompile(`^COM[1-9][0-9]{0,2}$`)

func simulatorPort() io.ReadWriteCloser {
	port := newSimulator()
	port.pos = grbl.Position{-45, 35, 0}
	return port
}
