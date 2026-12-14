package plotter

import (
	"errors"
	"io"

	"plottery.local/agent/internal/sheet"
)

// Check the selected travel limits before opening a USB session.
func (d *Service) ConnectUSB(width, height float64) error {
	limits := cornerProfile{Width: width, Height: height}
	if !limits.valid() || !limits.inside(sheet.PagePark) {
		return errors.New("подтвердите ход осей и доступность парковки X200 Y30")
	}
	return d.connectWithLimits("Web Serial", limits)
}

// NewBrowserService owns a single connection. A new worker creates a new
// service, with no access to the OS port list or saved positions.
func NewBrowserService(port io.ReadWriteCloser, notify func()) *Service {
	return &Service{notifyPageTurn: notify, open: func(name string) (io.ReadWriteCloser, error) {
		switch name {
		case simulatorName:
			return simulatorPort(), nil
		case "Web Serial":
			return port, nil
		}
		return nil, errors.New("выберите симулятор или Web Serial")
	}}
}
