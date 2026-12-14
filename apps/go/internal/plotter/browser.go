package plotter

import (
	"errors"
	"io"

	"plottery.local/agent/internal/sheet"
)

// The operator must confirm measured travel from the upper right stop.
func (d *Service) ConnectUSB(width, height float64) error {
	limits := cornerProfile{Width: width, Height: height}
	if !d.browser || !limits.valid() || !limits.inside(sheet.DesktopPark) {
		return errors.New("подтвердите ход осей и доступность парковки X200 Y30")
	}
	return d.connectWithLimits("Web Serial", "", limits)
}

// NewBrowserService owns a single connection. A new worker creates a new
// service, with no access to the OS port list or saved positions.
func NewBrowserService(port io.ReadWriteCloser, notify func()) *Service {
	return &Service{volatile: true, browser: true, notifyPageTurn: notify, open: func(name string) (io.ReadWriteCloser, error) {
		switch name {
		case simulatorName:
			return openPlotter(name)
		case "Web Serial":
			return port, nil
		}
		return nil, errors.New("выберите симулятор или Web Serial")
	}}
}
