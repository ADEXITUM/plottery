package main

import (
	"archive/zip"
	"io/fs"
	"path/filepath"
	"testing"
	"testing/fstest"
)

func TestPackageRelease(t *testing.T) {
	target := filepath.Join(t.TempDir(), "studio.zip")
	dist := fstest.MapFS{"index.html": {Data: []byte("studio")}, "assets/app.js": {}, "excalidraw/font.woff": {}}
	if err := pack(dist, target); err != nil {
		t.Fatal(err)
	}
	dist["sw.js"] = &fstest.MapFile{}
	if err := pack(dist, target); err != nil {
		t.Fatal(err)
	}
	dist["private"] = &fstest.MapFile{}
	if pack(dist, target) == nil {
		t.Fatal("unexpected file shipped")
	}
	delete(dist, "index.html")
	if pack(dist, target) == nil {
		t.Fatal("missing index accepted")
	}
	z, err := zip.OpenReader(target)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	data, err := fs.ReadFile(z, "index.html")
	if err != nil || string(data) != "studio" {
		t.Fatal(err, string(data))
	}
}
