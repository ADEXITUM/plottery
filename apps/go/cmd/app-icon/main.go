// Generate the Windows icon resource from the same image Vite uses as a favicon.
package main

import (
	"bytes"
	"image/png"
	"log"
	"os"
	"runtime"

	"github.com/tc-hib/winres"
)

func main() {
	input, err := os.Open("../vue/src/assets/plottery.png")
	if err != nil {
		log.Fatal(err)
	}
	defer input.Close()
	img, err := png.Decode(input)
	if err != nil {
		log.Fatal(err)
	}
	icon, err := winres.NewIconFromResizedImage(img, []int{16, 20, 24, 32, 40, 48, 64, 128, 256})
	if err != nil {
		log.Fatal(err)
	}
	var resources winres.ResourceSet
	// Wails loads icon group 3 for its window and taskbar button.
	if err := resources.SetIcon(winres.ID(3), icon); err != nil {
		log.Fatal(err)
	}
	var object bytes.Buffer
	if err := resources.WriteObject(&object, winres.Arch(runtime.GOARCH)); err != nil {
		log.Fatal(err)
	}
	if err := os.WriteFile("cmd/plottery/icon_windows_"+runtime.GOARCH+".syso", object.Bytes(), 0644); err != nil {
		log.Fatal(err)
	}
}
