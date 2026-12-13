//go:build desktop && production && (windows || darwin)

package main

import (
	"archive/zip"
	"bytes"
	_ "embed"
	"io/fs"
)

//go:embed studio.zip
var studioAssets []byte

func studio() fs.FS {
	assets, err := zip.NewReader(bytes.NewReader(studioAssets), int64(len(studioAssets)))
	if err != nil {
		panic(err)
	}
	return assets
}
