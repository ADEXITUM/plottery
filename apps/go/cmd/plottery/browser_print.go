//go:build desktop && (windows || darwin)

package main

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"regexp"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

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
