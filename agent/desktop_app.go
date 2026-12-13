//go:build plottery_desktop && (windows || darwin)

package main

import (
	"archive/zip"
	"bytes"
	"context"
	_ "embed"
	"encoding/base64"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sync"
	"time"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

//go:embed studio.zip
var studioAssets []byte

type Desktop struct {
	driver   plotterService
	ctx      context.Context
	end      context.CancelFunc
	inboxMu  sync.Mutex
	incoming string
}

func (app *Desktop) SavedPlotterPorts() ([]string, error) { return savedPlotterPorts() }
func (app *Desktop) Ports() ([]PlotterPort, error)        { return plotterPorts() }

var printTicket = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

func (app *Desktop) receivePrint(ctx context.Context, args []string) {
	if len(args) != 2 || args[0] != "--browser-print" || !printTicket.MatchString(args[1]) {
		return
	}
	path := filepath.Join(os.TempDir(), "plottery-print-"+args[1]+".json")
	// OpenRoot prevents a substituted link from reading outside the staging directory.
	root, err := os.OpenRoot(os.TempDir())
	if err != nil {
		return
	}
	defer root.Close()
	f, err := root.Open(filepath.Base(path))
	if err != nil {
		return
	}
	data, err := io.ReadAll(io.LimitReader(f, 16<<20+1))
	f.Close()
	if err != nil || len(data) > 16<<20 {
		return
	}
	app.inboxMu.Lock()
	app.incoming = string(data)
	app.inboxMu.Unlock()
	root.Remove(filepath.Base(path))
	runtime.EventsEmit(ctx, "plotter:browser-print")
}

func (app *Desktop) TakeBrowserPrint() string {
	app.inboxMu.Lock()
	defer app.inboxMu.Unlock()
	data := app.incoming
	app.incoming = ""
	return data
}
func (app *Desktop) Connect(port, settingsPort string) error {
	return app.driver.connectWithSettings(port, settingsPort)
}
func (app *Desktop) Status() PlotterStatus           { return app.driver.status() }
func (app *Desktop) Manual(request string) error     { return app.driver.manual(request) }
func (app *Desktop) ProbePenLift(lift float64) error { return app.driver.probePenLift(lift) }
func (app *Desktop) SavePenLift(lift float64) error  { return app.driver.savePenLift(lift) }
func (app *Desktop) PaperContact(port, face string) (float64, error) {
	return app.driver.paperContact(port, face, nil)
}
func (app *Desktop) SavePaperContact(port, face string, distance float64) error {
	_, err := app.driver.paperContact(port, face, &distance)
	return err
}
func (app *Desktop) ProbePaperContact(probe string, distance float64) error {
	return app.driver.probePaperContact(probe, distance)
}
func (app *Desktop) Park(edge string, depth float64) error {
	return app.driver.park(sheetClip{Edge: edge, Depth: depth})
}
func (app *Desktop) CheckStart(job string) error { return app.driver.page(job, false) }
func (app *Desktop) PrintPage(job string) error  { return app.driver.page(job, true) }
func (app *Desktop) PrintPageAtSpeed(job, speed string) error {
	return app.driver.pageAtSpeed(job, true, speed)
}
func (app *Desktop) Stop() { app.driver.stopMotion() }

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

func (app *Desktop) startup(ctx context.Context) {
	app.ctx = ctx
	var monitorCtx context.Context
	monitorCtx, app.end = context.WithCancel(ctx)
	go app.driver.monitor(monitorCtx)
	go func() {
		ticker := time.NewTicker(150 * time.Millisecond)
		defer ticker.Stop()
		var last PlotterStatus
		for {
			select {
			case <-monitorCtx.Done():
				return
			case <-ticker.C:
				if s := app.driver.status(); s != last {
					last = s
					runtime.EventsEmit(ctx, "plotter:status", s)
				}
			}
		}
	}()
}

func (app *Desktop) beforeClose(ctx context.Context) bool {
	d := &app.driver
	d.mu.Lock()
	if d.closing {
		d.mu.Unlock()
		return true
	}
	d.closing = true
	active, down := d.done != nil, d.state.Down
	d.mu.Unlock()
	if active || down {
		answer, err := runtime.MessageDialog(ctx, runtime.MessageDialogOptions{Type: runtime.QuestionDialog,
			Title: "Закрыть Plottery?", Message: "Плоттер выполняет команду или ручка опущена. Остановить работу и закрыть окно?", Buttons: []string{"Yes", "No"}, DefaultButton: "No", CancelButton: "No"})
		if err != nil || answer != "Yes" {
			d.mu.Lock()
			d.closing = false
			d.mu.Unlock()
			return true
		}
		if done := d.stop(); done != nil {
			<-done
			if s := d.status(); s.Phase == "error" {
				runtime.MessageDialog(ctx, runtime.MessageDialogOptions{Type: runtime.WarningDialog, Title: "Проверьте плоттер", Message: s.Message})
			}
		}
	}
	return false
}

func (app *Desktop) shutdown(context.Context) {
	app.end()
	if done := app.driver.stop(); done != nil {
		<-done
	}
	app.driver.wire.Lock()
	defer app.driver.wire.Unlock()
	app.driver.release()
}

func main() {
	assets, err := zip.NewReader(bytes.NewReader(studioAssets), int64(len(studioAssets)))
	if err != nil {
		panic(err)
	}
	app := &Desktop{driver: plotterService{open: openPlotter, identify: usbIdentity, notifyPageTurn: playPageTurn}}
	title, profile, instance := "Plottery", "WebView", "Plottery-Studio-Desktop"
	if os.Getenv("PLOTTERY_DESKTOP_DEV") == "1" {
		title, profile, instance = "Plottery · разработка", "WebView-dev", "Plottery-Studio-Development"
	}
	err = wails.Run(&options.App{Title: title, Width: 1280, Height: 860, MinWidth: 820, MinHeight: 600,
		AssetServer: &assetserver.Options{Assets: assets}, OnStartup: app.startup, OnDomReady: func(ctx context.Context) { app.receivePrint(ctx, os.Args[1:]) }, OnBeforeClose: app.beforeClose, OnShutdown: app.shutdown,
		Bind: []interface{}{app}, Windows: &windows.Options{WebviewUserDataPath: filepath.Join(os.Getenv("LOCALAPPDATA"), "Plottery", profile)},
		SingleInstanceLock: &options.SingleInstanceLock{UniqueId: instance,
			OnSecondInstanceLaunch: func(data options.SecondInstanceData) {
				runtime.WindowUnminimise(app.ctx)
				runtime.WindowShow(app.ctx)
				app.receivePrint(app.ctx, data.Args)
			}},
	})
	if err != nil {
		panic(err)
	}
}
