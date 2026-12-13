//go:build desktop && !production && (windows || darwin)

package main

import (
	"embed"
	"io/fs"
)

// Wails v2 enables frontenddevserverurl only with a non-nil asset FS.
// The launcher starts Vite and sets that URL before spawning this binary.
func studio() fs.FS { return embed.FS{} }
