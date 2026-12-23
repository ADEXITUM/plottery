package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"plottery/server/internal/httpapi"
	"plottery/server/internal/monitor"
	"plottery/server/internal/service"
	"plottery/server/internal/store"
)

func env(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok {
		return v
	}
	return fallback
}

func localMail(email, code string) error {
	if !strings.HasSuffix(email, "@example.test") {
		return errors.New("local domain required")
	}
	if file := os.Getenv("PLOTTERY_MAIL_FILE"); file != "" {
		return os.WriteFile(file, []byte(email+" "+code+"\n"), 0600)
	}
	fmt.Fprintf(os.Stderr, "Тестовая почта · %s · %s\n", email, code)
	return nil
}

var now = time.Now
var send = localMail

func main() {
	if err := run(); err != nil {
		slog.Error("api", "error", err)
		os.Exit(1)
	}
}

func run() error {
	if len(os.Args) == 4 && (os.Args[1] == "backup" || os.Args[1] == "restore") {
		return store.Snapshot(os.Args[2], os.Args[3])
	}
	port := flag.Int("port", 4322, "loopback port")
	origin := flag.String("origin", env("PLOTTERY_ORIGIN", "http://127.0.0.1:4320"), "public web origin")
	filename := flag.String("db", env("PLOTTERY_DB", "local/pilot/access.sqlite"), "SQLite path")
	owner := flag.String("owner", env("PLOTTERY_OWNER", "owner@example.test"), "owner email")
	flag.Parse()
	u, err := url.Parse(*origin)
	if err != nil || u.Scheme != "http" && u.Scheme != "https" || u.Hostname() != "localhost" && u.Hostname() != "127.0.0.1" || u.Scheme+"://"+u.Host != *origin {
		return errors.New("invalid pilot origin")
	}
	path, err := filepath.Abs(*filename)
	if err != nil {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	listener, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", *port))
	if err != nil {
		return err
	}
	defer listener.Close()
	if u.Port() == "0" {
		*origin = u.Scheme + "://" + u.Hostname() + ":" + fmt.Sprint(listener.Addr().(*net.TCPAddr).Port)
	}
	db, err := store.Open(path)
	if err != nil {
		return err
	}
	defer db.Close()
	svc, err := service.New(db, *owner, send)
	if err != nil {
		return err
	}
	api := &httpapi.API{Service: svc, Origin: *origin, Now: now}
	if os.Getenv("PLOTTERY_OPS") == "1" {
		api.Log = slog.New(slog.NewJSONHandler(os.Stdout, nil))
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if os.Getenv("PLOTTERY_OPS") != "0" {
		var notify func(string) error
		if os.Getenv("PLOTTERY_TELEGRAM") == "1" {
			token, e := os.ReadFile("/run/secrets/tg_token")
			chat, e2 := os.ReadFile("/run/secrets/tg_chat")
			if e != nil || e2 != nil || len(strings.TrimSpace(string(token))) == 0 || len(strings.TrimSpace(string(chat))) == 0 {
				return errors.New("missing Telegram credentials")
			}
			notify = monitor.Telegram(strings.TrimSpace(string(token)), strings.TrimSpace(string(chat)))
		}
		m, err := monitor.New(db, path, env("PLOTTERY_OPS_DIR", filepath.Join(filepath.Dir(path), "ops")), notify)
		if err != nil {
			return err
		}
		api.Monitor = m
		m.Tick(ctx, now())
		done := make(chan struct{})
		go func() {
			defer close(done)
			tick := time.NewTicker(time.Minute)
			defer tick.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-tick.C:
					m.Tick(ctx, now())
				}
			}
		}()
		defer func() { stop(); <-done }()
	}
	server := http.Server{Handler: api, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second}
	done := make(chan struct{})
	go func() {
		defer close(done)
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		server.Shutdown(shutdown)
	}()
	fmt.Println("API", listener.Addr())
	err = server.Serve(listener)
	stop()
	<-done
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}
