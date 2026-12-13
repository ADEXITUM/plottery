//go:build plottery_desktop && (windows || darwin)

package main

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func TestClipboardImageFile(t *testing.T) {
	var data bytes.Buffer
	if err := png.Encode(&data, image.NewGray(image.Rect(0, 0, 8, 8))); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	path := filepath.Join(dir, "Рисунок.PNG")
	if err := os.WriteFile(path, data.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	saved, err := readClipboardImage(path)
	if err != nil || saved == nil || saved.Name != filepath.Base(path) || saved.Type != "image/png" {
		t.Fatalf("unexpected clipboard image: %v, %v", saved, err)
	}
	if saved.Data != base64.StdEncoding.EncodeToString(data.Bytes()) {
		t.Fatal("clipboard image differs from the selected file")
	}
	wrongType := filepath.Join(dir, "renamed.jpg")
	if err := os.WriteFile(wrongType, data.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := readClipboardImage(wrongType); err == nil {
		t.Fatal("a mislabeled file was accepted")
	}
}
