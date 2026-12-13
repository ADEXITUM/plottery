//go:build plottery_desktop

package main

import (
	_ "embed"
	"unsafe"

	"golang.org/x/sys/windows"
)

//go:embed turn-page.wav
var turnSound []byte

var playSound = windows.NewLazySystemDLL("winmm.dll").NewProc("PlaySoundW")

// Synchronous playback keeps the embedded buffer valid. The print worker starts
// us in a separate goroutine only after confirming the raised pen in the park.
func playPageTurn() {
	const soundMemory, noDefault = 0x0004, 0x0002
	playSound.Call(uintptr(unsafe.Pointer(&turnSound[0])), 0, soundMemory|noDefault)
}
