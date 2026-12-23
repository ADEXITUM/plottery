package monitor

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"plottery/server/internal/store"
)

func TestMonitorRecoveryAndRetention(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "test.sqlite")
	db, err := store.Open(file)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var messages []string
	failed := true
	send := func(s string) error {
		if failed {
			return errors.New("transport")
		}
		messages = append(messages, s)
		return nil
	}
	free := .02
	open := func() *Monitor {
		m, err := New(db, file, dir, send)
		if err != nil {
			t.Fatal(err)
		}
		m.usage = func(string) (float64, error) { return free, nil }
		return m
	}
	m := open()
	at := time.Date(2026, 12, 2, 5, 0, 0, 0, time.UTC)
	tick := func() { m.Tick(context.Background(), at) }
	tick()
	if !strings.Contains(m.Metrics(), "plottery_open_incidents 1") || len(m.incidents) != 1 {
		t.Fatalf("incidents %v", m.Status())
	}
	failed = false
	tick()
	m = open()
	tick()
	free = .1
	tick()
	tick()
	if len(messages) != 2 || !strings.Contains(messages[1], "Восстановлено") || len(m.incidents) != 0 {
		t.Fatal(messages)
	}
	at = at.Add(4 * time.Hour)
	for range 9 {
		tick()
		tick()
		at = at.Add(24 * time.Hour)
	}
	files, err := os.ReadDir(filepath.Join(dir, "backups"))
	if err != nil || len(files) != 7 || len(messages) != 11 || !strings.Contains(messages[2], "2026-12-01") {
		t.Fatal(err, files, messages)
	}
}

func TestAlertThresholds(t *testing.T) {
	flags := alerts(store.Counts{"usbErrors": 3, "invalidCodes": 10, "missing": 1, "delivery": 1, "internal": 1}, store.Counts{"start": 10, "printed": 2}, store.Counts{"start": 20, "printed": 18})
	for k, v := range flags {
		if !v {
			t.Error(k)
		}
	}
	if alerts(nil, store.Counts{"start": 2}, store.Counts{"start": 200, "printed": 160})["conversion"] {
		t.Error("small sample")
	}
}
