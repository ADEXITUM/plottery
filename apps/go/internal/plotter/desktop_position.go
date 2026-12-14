package plotter

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"

	"go.bug.st/serial"
	"go.bug.st/serial/enumerator"
	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

// Only the most recently positioned USB plotter owns this record. The serial
// port remains exclusive while the driver invalidates, moves and confirms.
type restingPosition struct {
	Version int       `json:"version"`
	Port    string    `json:"port"`
	USBID   string    `json:"usbID,omitempty"`
	Table   []float64 `json:"table"` // physical X/Y and Z relative to raised writing clearance
	Work    []float64 `json:"work"`  // WPos at the same instant
}

func usbIdentity(port string) string {
	devices, _ := enumerator.GetDetailedPortsList()
	for _, p := range devices {
		if p.Name == port && p.IsUSB && p.SerialNumber != "" {
			return strings.Join([]string{p.VID, p.PID, p.SerialNumber}, "/")
		}
	}
	return ""
}
func restingFile() (string, error) {
	dir, err := penSettingsDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "last-position.json"), nil
}

func clearRestingPosition() error {
	file, err := restingFile()
	if err == nil {
		err = os.Remove(file)
	}
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("не удалось сбросить сохранённое положение плоттера: %w", err)
	}
	return nil
}

// Command-line sessions can use an arbitrary origin and can move the same
// machine through a different COM port. Invalidate only after acquiring USB.
func openMovementController(port string) (serial.Port, error) {
	p, err := grbl.Open(port)
	if err != nil {
		return nil, err
	}
	if err = clearRestingPosition(); err != nil {
		p.Close()
		return nil, err
	}
	return p, nil
}

func (d *Service) invalidatePosition() error {
	if d.volatile {
		return nil
	}
	return clearRestingPosition()
}

func (d *Service) rememberPosition() error {
	if d.volatile {
		return nil
	}
	p := d.panel
	if d.name == simulatorName || p == nil || !p.bound {
		return nil
	}
	work := p.s.current
	pos := restingPosition{2, d.name, d.usbID, []float64{p.at.X, p.at.Y, work[2] - p.origin.Work[2]}, work[:]}
	file, err := restingFile()
	if err != nil {
		return err
	}
	dir := filepath.Dir(file)
	if err = os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".last-position-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	err = json.NewEncoder(tmp).Encode(pos)
	if err == nil {
		err = tmp.Sync()
	}
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(tmp.Name(), file)
	}
	return err
}

func (d *Service) restorePosition() (bool, error) {
	file, err := restingFile()
	if err != nil {
		return false, err
	}
	data, err := os.ReadFile(file)
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	var saved restingPosition
	// Version 1 was bound to the former X216 tip reference.
	if json.Unmarshal(data, &saved) != nil || saved.Version != 2 || len(saved.Table) != 3 || len(saved.Work) != 3 || !savedPortName(saved.Port) {
		return false, clearRestingPosition()
	}
	if saved.USBID != "" || d.usbID != "" {
		if d.usbID != saved.USBID {
			return false, nil
		}
	} else if saved.Port != d.name && saved.Port != d.settingsPort {
		return false, nil
	}
	p := d.panel
	work := p.s.current
	old := grbl.Position(saved.Work)
	at := sheet.Point{X: saved.Table[0], Y: saved.Table[1]}
	z := saved.Table[2]
	// With motors stationary across power-off, a fresh zero changes the
	// controller frame. Only reuse it at a previously confirmed raised height.
	unchanged := near(work, old)
	lift, err := p.s.liftSetting.load()
	atClearance := err == nil && lift != 0 && math.Abs(lift) <= 5 && math.Abs(z-lift) < .001
	raisedHeight := math.Abs(z) < .001 || atClearance
	restartedRaised := (p.s.powerOn || work == (grbl.Position{})) && raisedHeight
	if (!unchanged && !restartedRaised) || math.Abs(z) > 10 || (!p.s.corners.inside(at) && at != sheet.UpperRightStop) {
		return false, clearRestingPosition()
	}
	raised := work
	raised[2] -= z
	p.origin = motion.Origin{Grid: at, Work: raised}
	p.bound, p.at, p.fromCorner = true, at, at == sheet.UpperRightStop
	p.down = !raisedHeight
	return true, d.rememberPosition()
}
