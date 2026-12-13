package main

import (
	"errors"
	"fmt"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// The setting is relative to the raised tip. It contains no machine coordinates.
type penSetting string

func (p penSetting) forFace(face string) penSetting {
	if p == "" || face == "" {
		return p
	}
	return penSetting(string(p) + "." + face)
}

func penSettingsDir() (string, error) {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		dir, err := os.UserConfigDir()
		if err != nil {
			return "", err
		}
		base = dir
	}
	return filepath.Join(base, "Plottery", "agent"), nil
}

func penSettingFor(port string) (penSetting, error) {
	dir, err := penSettingsDir()
	if err != nil {
		return "", err
	}
	return penSetting(filepath.Join(dir, "btwriter-"+url.PathEscape(port)+".depth-mm")), nil
}

func savedPlotterPorts() ([]string, error) {
	dir, err := penSettingsDir()
	if err != nil {
		return nil, err
	}
	files, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return []string{}, nil
	}
	if err != nil {
		return nil, err
	}
	var ports []string
	for _, file := range files {
		name := file.Name()
		if file.IsDir() || !strings.HasPrefix(name, "btwriter-") || !strings.HasSuffix(name, ".lift-mm") {
			continue
		}
		port, err := url.PathUnescape(strings.TrimSuffix(strings.TrimPrefix(name, "btwriter-"), ".lift-mm"))
		if err == nil && savedPortName(port) {
			ports = append(ports, port)
		}
	}
	return ports, nil
}

func parsePenDepth(raw string) (float64, error) {
	return parsePenTravel(raw, 10)
}

func parsePenTravel(raw string, limit float64) (float64, error) {
	d, err := strconv.ParseFloat(strings.ReplaceAll(strings.TrimSpace(raw), ",", "."), 64)
	if err != nil || math.IsNaN(d) || math.Abs(d) < .1 || math.Abs(d) > limit {
		return 0, fmt.Errorf("допустимый ход ручки от 0.1 до %g мм со знаком", limit)
	}
	return d, nil
}

func (p penSetting) load() (float64, error) {
	if p == "" {
		return 0, nil
	}
	b, err := os.ReadFile(string(p))
	if errors.Is(err, os.ErrNotExist) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	return parsePenDepth(string(b))
}

func (p penSetting) save(depth float64) error {
	if p == "" {
		return nil
	}
	if depth == 0 {
		err := os.Remove(string(p))
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	dir := filepath.Dir(string(p))
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".pen-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.WriteString(strconv.FormatFloat(depth, 'f', -1, 64) + "\n")
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), string(p))
}
