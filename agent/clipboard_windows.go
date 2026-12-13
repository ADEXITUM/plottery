//go:build plottery_desktop

package main

import (
	"path/filepath"
	"runtime"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	clipboardUser32     = windows.NewLazySystemDLL("user32.dll")
	openClipboard       = clipboardUser32.NewProc("OpenClipboard")
	closeClipboard      = clipboardUser32.NewProc("CloseClipboard")
	getClipboardData    = clipboardUser32.NewProc("GetClipboardData")
	clipboardShell32    = windows.NewLazySystemDLL("shell32.dll")
	queryClipboardFiles = clipboardShell32.NewProc("DragQueryFileW")
)

func clipboardImagePath() string {
	const fileDropFormat = 15
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	opened, _, _ := openClipboard.Call(0)
	if opened == 0 {
		return ""
	}
	defer closeClipboard.Call()
	drop, _, _ := getClipboardData.Call(fileDropFormat)
	if drop == 0 {
		return ""
	}
	count, _, _ := queryClipboardFiles.Call(drop, 0xffffffff, 0, 0)
	for i := uintptr(0); i < count && i < 128; i++ {
		length, _, _ := queryClipboardFiles.Call(drop, i, 0, 0)
		if length == 0 || length > 32767 {
			continue
		}
		buffer := make([]uint16, length+1)
		got, _, _ := queryClipboardFiles.Call(drop, i, uintptr(unsafe.Pointer(&buffer[0])), uintptr(len(buffer)))
		path := syscall.UTF16ToString(buffer)
		if got == length && filepath.IsAbs(path) && len(filepath.VolumeName(path)) == 2 && imageType(path) != "" {
			return path
		}
	}
	return ""
}
