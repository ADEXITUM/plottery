package main

import (
	"errors"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// The setting is relative to the raised tip. It contains no machine coordinates.
type penSetting string

func penSettingFor(port string) (penSetting, error) {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		dir, err := os.UserConfigDir()
		if err != nil {
			return "", err
		}
		base = dir
	}
	return penSetting(filepath.Join(base, "Plottery", "agent", "btwriter-"+url.PathEscape(port)+".depth-mm")), nil
}

func parsePenDepth(raw string) (float64, error) {
	d, err := strconv.ParseFloat(strings.ReplaceAll(strings.TrimSpace(raw), ",", "."), 64)
	if err != nil || math.IsNaN(d) || math.Abs(d) < .1 || math.Abs(d) > 5 {
		return 0, errors.New("допустимый ход ручки от 0.1 до 5 мм со знаком")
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
