//go:build desktop && (windows || darwin)

package main

import (
	"context"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"plottery.local/agent/internal/plotter"
)

func (app *Desktop) startup(ctx context.Context) {
	app.ctx = ctx
	var monitorCtx context.Context
	monitorCtx, app.end = context.WithCancel(ctx)
	go app.driver.Monitor(monitorCtx)
	go func() {
		ticker := time.NewTicker(150 * time.Millisecond)
		defer ticker.Stop()
		var last plotter.Status
		for {
			select {
			case <-monitorCtx.Done():
				return
			case <-ticker.C:
				if s := app.driver.Status(); s != last {
					last = s
					runtime.EventsEmit(ctx, "plotter:status", s)
				}
			}
		}
	}()
}

func (app *Desktop) beforeClose(ctx context.Context) bool {

	return !app.driver.RequestClose(func() bool {
		answer, err := runtime.MessageDialog(ctx, runtime.MessageDialogOptions{Type: runtime.QuestionDialog,
			Title: "Закрыть Plottery?", Message: "Плоттер выполняет команду или ручка опущена. Остановить работу и закрыть окно?", Buttons: []string{"Yes", "No"}, DefaultButton: "No", CancelButton: "No"})

		return err == nil && answer == "Yes"
	}, func(message string) {
		runtime.MessageDialog(ctx, runtime.MessageDialogOptions{Type: runtime.WarningDialog, Title: "Проверьте плоттер", Message: message})
	})
}

func (app *Desktop) shutdown(context.Context) {
	app.end()
	app.driver.Close()
}
