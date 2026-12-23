package monitor

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"plottery/server/internal/store"
)

var labels = map[string]string{
	"db": "База учёта недоступна", "internal": "Ошибки сервера или записи в базу",
	"missing": "Оплаченный заказ без записи о выдаче Pro", "delivery": "Остановка доставки писем",
	"backup": "Нет свежей резервной копии", "disk": "Осталось меньше 10% места на диске",
	"usb": "Ошибки USB у нескольких пользователей", "codes": "Много неудачных активаций",
	"conversion": "Доля успешной пробной печати резко снизилась",
}

type Monitor struct {
	db              *store.DB
	path, dir, file string
	send            func(string) error
	state           map[string]any
	usage           func(string) (float64, error)
	mu              sync.RWMutex
	lastError       time.Time
	counters        map[string]float64
	incidents       []string
}

func New(db *store.DB, path, dir string, send func(string) error) (*Monitor, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	name := "local-incidents.json"
	if send != nil {
		name = "incidents.json"
	}
	m := &Monitor{db: db, path: path, dir: dir, file: filepath.Join(dir, name), send: send, usage: disk, counters: map[string]float64{"requests_total": 0, "failures_total": 0, "request_seconds_total": 0}}
	raw, _ := os.ReadFile(m.file)
	if json.Unmarshal(raw, &m.state) != nil || m.state == nil {
		m.state = map[string]any{}
	}
	return m, nil
}

func (m *Monitor) Record(code int, d time.Duration) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.counters["requests_total"]++
	m.counters["request_seconds_total"] += d.Seconds()
	if code >= 500 {
		m.lastError = time.Now()
		m.counters["failures_total"]++
	}
}

func (m *Monitor) Metrics() string {
	m.mu.RLock()
	defer m.mu.RUnlock()
	var b strings.Builder
	for k, v := range m.counters {
		fmt.Fprintf(&b, "plottery_%s %g\n", k, v)
	}
	return b.String()
}

func (m *Monitor) Status() any {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := store.Row{"telegram": m.send != nil, "incidents": m.incidents}
	for k, v := range m.counters {
		out[k] = v
	}
	return out
}

func (m *Monitor) notify(key string, value any, text string) {
	if m.state[key] == value || value == false && m.state[key] != true {
		return
	}
	if m.send != nil {
		if m.send("Plottery · "+text) != nil {
			slog.Warn("notification failed", "key", key)
			return
		}
	} else {
		slog.Info("notice", "text", text)
	}
	next := maps.Clone(m.state)
	next[key] = value
	data, _ := json.Marshal(next)
	if os.WriteFile(m.file+".tmp", data, 0600) == nil && os.Rename(m.file+".tmp", m.file) == nil {
		m.state = next
	} else {
		slog.Warn("cannot persist notification state")
	}
}

func Telegram(token, chat string) func(string) error {
	client := http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	return func(text string) error {
		b, _ := json.Marshal(map[string]string{"chat_id": chat, "text": text})
		res, err := client.Post("https://api.telegram.org/bot"+token+"/sendMessage", "application/json", bytes.NewReader(b))
		if err != nil {
			return errors.New("telegram unavailable")
		}
		defer res.Body.Close()
		var reply struct{ OK bool }
		if res.StatusCode != 200 || json.NewDecoder(res.Body).Decode(&reply) != nil || !reply.OK {
			return errors.New("delivery failed")
		}
		return nil
	}
}

func (m *Monitor) backup(today time.Time) error {
	dir := filepath.Join(m.dir, "backups")
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	path := filepath.Join(dir, today.Format(time.DateOnly)+".sqlite")
	if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
		tmp, err := os.MkdirTemp(dir, ".snapshot-")
		if err != nil {
			return err
		}
		defer os.RemoveAll(tmp)
		f := filepath.Join(tmp, "ledger")
		if err = store.Snapshot(m.path, f); err != nil {
			return err
		}
		if err = os.Rename(f, path); err != nil {
			return err
		}
	} else if err != nil {
		return err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	for _, e := range entries {
		date, err := time.Parse("2006-01-02.sqlite", e.Name())
		if err == nil && !e.IsDir() && date.Before(today.AddDate(0, 0, -6)) {
			if err = os.Remove(filepath.Join(dir, e.Name())); err != nil {
				return err
			}
		}
	}
	return nil
}

func alerts(h, current, base store.Counts) map[string]bool {
	return map[string]bool{
		"missing":    h["missing"] > 0,
		"internal":   h["internal"] > 0,
		"delivery":   h["delivery"] > 0,
		"usb":        h["usbErrors"] >= 3,
		"codes":      h["invalidCodes"] >= 10,
		"conversion": current["start"] >= 10 && base["start"] >= 20 && 2*current["printed"]*base["start"] < base["printed"]*current["start"]}
}

func (m *Monitor) daily(ctx context.Context, today time.Time) {
	key := today.AddDate(0, 0, -1).Format(time.DateOnly)
	if m.state["daily"] == key {
		return
	}
	end := today.UnixMilli()
	s, err := m.db.Report(ctx, end-store.Day, end)
	if err != nil {
		return
	}
	active, failures, err := m.db.DailyTotals(ctx, end)
	if err != nil {
		return
	}
	conversion := fmt.Sprintf("%d из %d", s["converted"], s["printed"])
	if s["printed"] > 0 {
		conversion += fmt.Sprintf(" (%.1f%%)", 100*float64(s["converted"])/float64(s["printed"]))
	}
	text := fmt.Sprintf(`%s
Открыли главную · %d
Открыли пробу · %d
Подключили USB · %d
Напечатали · %d
Оплатили · %d
После печати · %s
За вычетом возвратов · %d ₽
Активных Pro · %d
Ошибки сервера и почты · %d`, key, s["visit"], s["studio"], s["usb"], s["printed"], s["paid"], conversion, s["gross"]-s["refunded"], active, failures)
	m.notify("daily", key, text)
}

// Tick runs serially. Disk I/O and notification delivery never hold the metrics lock.
func (m *Monitor) Tick(ctx context.Context, now time.Time) {
	today := now.UTC().Truncate(24 * time.Hour)
	at := today.UnixMilli()
	free, diskErr := m.usage(filepath.Dir(m.path))
	backup := m.backup(today)
	health, e1 := m.db.Health(ctx, now.UnixMilli())
	current, e2 := m.db.Report(ctx, at, at+store.Day)
	base, e3 := m.db.Report(ctx, at-7*store.Day, at)
	flags := alerts(health, current, base)
	flags["db"] = e1 != nil || e2 != nil || e3 != nil
	flags["backup"] = backup != nil
	flags["disk"] = diskErr != nil || free < .1
	m.mu.Lock()
	flags["internal"] = flags["internal"] || time.Since(m.lastError) < 15*time.Minute
	incidents := []string{}
	for k, v := range flags {
		if v {
			incidents = append(incidents, labels[k])
		}
	}
	sort.Strings(incidents)
	m.incidents = incidents
	m.counters["open_incidents"] = float64(len(incidents))
	m.counters["free_disk_ratio"] = free
	if backup == nil {
		m.counters["last_backup_day_seconds"] = float64(today.Unix())
	}
	for k, v := range health {
		m.counters[k] = float64(v)
	}
	for k, v := range map[string]string{"visitors_today": "visit", "printed_today": "printed", "paid_today": "paid"} {
		m.counters[k] = float64(current[v])
	}
	m.mu.Unlock()
	for k, v := range flags {
		label := "Восстановлено · "
		if v {
			label = "Требует внимания · "
		}
		m.notify(k, v, label+labels[k])
	}
	if now.UTC().Hour() >= 6 && !flags["db"] {
		m.daily(ctx, today)
	}
}
