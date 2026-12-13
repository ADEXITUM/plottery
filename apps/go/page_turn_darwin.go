//go:build plottery_desktop

package main

import (
	"os"
	"os/exec"
	"path/filepath"
)

func playPageTurn() {
	binary, err := os.Executable()
	if err == nil {
		cue := filepath.Join(filepath.Dir(binary), "..", "Resources", "turn-page.wav")
		_ = exec.Command("/usr/bin/afplay", cue).Run()
	}
}
