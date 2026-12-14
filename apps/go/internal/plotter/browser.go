package plotter

import (
	"errors"
	"io"
)

// NewBrowserService owns a single connection. A new worker creates a new
// service, with no access to the OS port list or saved positions.
func NewBrowserService(port io.ReadWriteCloser, notify func()) *Service {
	return &Service{volatile: true, notifyPageTurn: notify, open: func(name string) (io.ReadWriteCloser, error) {
		switch name {
		case simulatorName:
			return openPlotter(name)
		case "Web Serial":
			return port, nil
		}
		return nil, errors.New("выберите симулятор или Web Serial")
	}}
}
