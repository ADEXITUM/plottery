// Command studio-assets packages Vite output for the Windows and macOS builds.
// Run from the module directory after the frontend build.
package main

import (
	"archive/zip"
	"errors"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"runtime"
)

func main() {
	if runtime.GOOS == "windows" {
		if err := writeWindowsIcon(); err != nil {
			log.Fatal(err)
		}
	}
	if err := pack(os.DirFS("../vue/dist"), "cmd/plottery/studio.zip"); err != nil {
		log.Fatal(err)
	}
}

func pack(dist fs.FS, target string) error {
	for _, name := range []string{"index.html", "assets", "excalidraw"} {
		if _, err := fs.Stat(dist, name); err != nil {
			return err
		}
	}
	// A release must not silently ship unrelated files left in dist.
	entries, err := fs.ReadDir(dist, ".")
	if err != nil {
		return err
	}
	for _, entry := range entries {
		switch entry.Name() {
		case "index.html", "assets", "excalidraw":
			continue
		case "sw.js":
			if !entry.IsDir() {
				continue
			}
		}

		return errors.New("unexpected Vite output alongside index.html, assets, excalidraw and sw.js")
	}
	tmp, err := os.CreateTemp(filepath.Dir(target), ".studio-*.zip")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	w := zip.NewWriter(tmp)
	if err = errors.Join(w.AddFS(dist), w.Close(), tmp.Close()); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), target)
}
