//go:build desktop && (windows || darwin)

package main

import (
	"context"
	"os"
	"path/filepath"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
	"github.com/wailsapp/wails/v2/pkg/runtime"
	"plottery.local/agent/internal/plotter"
)

func main() {
	app := &Desktop{driver: plotter.NewService(playPageTurn)}
	title, profile, instance := "Plottery", "WebView", "Plottery-Studio-Desktop"
	if os.Getenv("PLOTTERY_DESKTOP_DEV") == "1" {
		title, profile, instance = "Plottery · разработка", "WebView-dev", "Plottery-Studio-Development"
	}
	err := wails.Run(&options.App{
		Title: title, Width: 1280, Height: 860, MinWidth: 820, MinHeight: 600,
		AssetServer:   &assetserver.Options{Assets: studio()},
		OnStartup:     app.startup,
		OnDomReady:    func(ctx context.Context) { app.receivePrint(ctx, os.Args[1:]) },
		OnBeforeClose: app.beforeClose,
		OnShutdown:    app.shutdown,
		Bind:          []interface{}{app},
		Windows:       &windows.Options{WebviewUserDataPath: filepath.Join(os.Getenv("LOCALAPPDATA"), "Plottery", profile)},
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId: instance,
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
