package main

import (
	"bytes"
	"image/png"
	"os"
	"runtime"

	"github.com/tc-hib/winres"
)

// Use the same source as the Vue favicon for the window and taskbar.
func writeWindowsIcon() error {
	input, err := os.Open("../vue/src/assets/plottery.png")
	if err != nil {
		return err
	}
	defer input.Close()
	img, err := png.Decode(input)
	if err != nil {
		return err
	}
	icon, err := winres.NewIconFromResizedImage(img, []int{16, 20, 24, 32, 40, 48, 64, 128, 256})
	if err != nil {
		return err
	}
	var resources winres.ResourceSet
	// Wails loads icon group 3 for its window and taskbar button.
	if err := resources.SetIcon(winres.ID(3), icon); err != nil {
		return err
	}
	var object bytes.Buffer
	if err := resources.WriteObject(&object, winres.Arch(runtime.GOARCH)); err != nil {
		return err
	}
	return os.WriteFile("cmd/plottery/icon_windows_"+runtime.GOARCH+".syso", object.Bytes(), 0644)
}
