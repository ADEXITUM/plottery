//go:build plottery_desktop && (windows || darwin)

package main

import (
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

type ClipboardImage struct {
	Name string `json:"name"`
	Type string `json:"type"`
	Data string `json:"data"`
}

func imageType(path string) string {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	}
	return ""
}

func (app *Desktop) ClipboardImage() (*ClipboardImage, error) {
	path := clipboardImagePath()
	if path == "" {
		return nil, nil
	}
	return readClipboardImage(path)
}

func readClipboardImage(path string) (*ClipboardImage, error) {
	const maxImageBytes = 12 * 1024 * 1024
	kind := imageType(path)
	if kind == "" {
		return nil, errors.New("выберите PNG или JPEG")
	}
	info, err := os.Lstat(path)
	if err != nil {
		return nil, errors.New("не удалось прочитать скопированный файл")
	}
	if !info.Mode().IsRegular() || info.Size() > maxImageBytes {
		return nil, errors.New("скопируйте обычный файл PNG или JPEG размером до 12 МБ")
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, errors.New("не удалось открыть скопированный файл")
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxImageBytes+1))
	if err != nil || len(data) > maxImageBytes || http.DetectContentType(data) != kind {
		return nil, errors.New("не удалось прочитать скопированный файл PNG или JPEG")
	}
	return &ClipboardImage{Name: filepath.Base(path), Type: kind, Data: base64.StdEncoding.EncodeToString(data)}, nil
}
