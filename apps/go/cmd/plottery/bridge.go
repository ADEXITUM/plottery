//go:build desktop && (windows || darwin)

package main

import (
	"context"
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"sync"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"plottery.local/agent/internal/plotter"
	"plottery.local/agent/internal/sheet"
)

type Desktop struct {
	driver   *plotter.Service
	ctx      context.Context
	end      context.CancelFunc
	inboxMu  sync.Mutex
	incoming string
}

func (app *Desktop) SavedPlotterPorts() ([]string, error) { return plotter.SavedPorts() }
func (app *Desktop) Ports() ([]plotter.Port, error)       { return plotter.Ports() }

func (app *Desktop) Connect(port, settingsPort string) error {
	return app.driver.Connect(port, settingsPort)
}
func (app *Desktop) Status() plotter.Status          { return app.driver.Status() }
func (app *Desktop) Manual(request string) error     { return app.driver.Manual(request) }
func (app *Desktop) ProbePenLift(lift float64) error { return app.driver.ProbePenLift(lift) }
func (app *Desktop) SavePenLift(lift float64) error  { return app.driver.SavePenLift(lift) }
func (app *Desktop) PaperContact(port, face string) (float64, error) {
	return app.driver.PaperContact(port, face, nil)
}
func (app *Desktop) SavePaperContact(port, face string, distance float64) error {
	_, err := app.driver.PaperContact(port, face, &distance)
	return err
}
func (app *Desktop) ProbePaperContact(probe string, distance float64) error {
	return app.driver.ProbePaperContact(probe, distance)
}
func (app *Desktop) Park(edge string, depth float64) error {
	return app.driver.Park(sheet.Clip{Edge: edge, Depth: depth})
}
func (app *Desktop) CheckStart(job string) error { return app.driver.CheckStart(job) }
func (app *Desktop) PrintPageAtSpeed(job, speed string) error {
	return app.driver.PrintPage(job, speed)
}
func (app *Desktop) SetPaused(run uint64, pause bool) error { return app.driver.SetPaused(run, pause) }
func (app *Desktop) AcknowledgePage(run uint64)             { app.driver.AcknowledgePage(run) }
func (app *Desktop) Stop()                                  { app.driver.StopMotion() }

func (app *Desktop) SaveFile(name, encoded string) (bool, error) {
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return false, err
	}
	path, err := runtime.SaveFileDialog(app.ctx, runtime.SaveDialogOptions{Title: "Сохранить файл", DefaultFilename: filepath.Base(name)})
	if err != nil || path == "" {
		return false, err
	}
	f, err := os.CreateTemp(filepath.Dir(path), ".plottery-*")
	if err != nil {
		return false, err
	}
	defer os.Remove(f.Name())
	_, writeErr := f.Write(data)
	closeErr := f.Close()
	if err = errors.Join(writeErr, closeErr); err != nil {
		return false, err
	}
	err = os.Rename(f.Name(), path)
	return err == nil, err
}
