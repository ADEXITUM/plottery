package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"plottery/server/internal/service"
)

type Monitor interface {
	Status() any
	Metrics() string
	Record(int, time.Duration)
}

type API struct {
	Service *service.Service
	Origin  string
	Now     func() time.Time
	Monitor Monitor
	Log     *slog.Logger
}

type route struct {
	fields        string
	admin, public bool
}

var routes = map[string]route{
	"/api/access/session":  {"GET", false, true},
	"/api/access/pro":      {"GET", false, false},
	"/api/access/request":  {"email", false, true},
	"/api/access/verify":   {"email code", false, true},
	"/api/access/logout":   {"", false, true},
	"/api/access/observe":  {"stage", false, true},
	"/api/access/support":  {"email model message", false, true},
	"/api/access/partner":  {"email model quantity language", false, true},
	"/api/access/orders":   {"days", false, false},
	"/api/access/cancel":   {"orderId", false, false},
	"/api/access/redeem":   {"code", false, false},
	"/api/admin":           {"GET", true, false},
	"/api/admin/cancel":    {"orderId", true, false},
	"/api/admin/confirm":   {"orderId amount currency reference", true, false},
	"/api/admin/refund":    {"orderId", true, false},
	"/api/admin/batch":     {"label days count requestId", true, false},
	"/api/admin/revoke":    {"codeId", true, false},
	"/api/admin/extend":    {"userId days requestId", true, false},
	"/api/admin/terminate": {"userId", true, false},
}

var content = regexp.MustCompile(`(?i)^application/json(\s*;\s*charset=utf-8)?$`)
var identifier = regexp.MustCompile(`^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$`)

func decode(req *http.Request, fields string, c *service.Command) error {
	if !content.MatchString(req.Header.Get("Content-Type")) {
		return &service.Fault{Status: 415, Reason: "invalid", Message: "Нужны данные в формате JSON."}
	}
	b, err := io.ReadAll(io.LimitReader(req.Body, 4097))
	if err != nil {
		return service.Invalid
	}
	if len(b) > 4096 {
		return &service.Fault{Status: 413, Reason: "invalid", Message: "Слишком большой запрос."}
	}
	// Exact per-route fields, including case. Reject duplicates before mapping to the command.
	decoder := json.NewDecoder(bytes.NewReader(b))
	if token, e := decoder.Token(); e != nil || token != json.Delim('{') {
		return service.Invalid
	}
	remaining := map[string]bool{}
	for _, k := range strings.Fields(fields) {
		remaining[k] = true
	}
	for decoder.More() {
		key, e := decoder.Token()
		k, ok := key.(string)
		if e != nil || !ok || !remaining[k] {
			return service.Invalid
		}
		delete(remaining, k)
		var raw json.RawMessage
		if decoder.Decode(&raw) != nil || string(raw) == "null" {
			return service.Invalid
		}
		if strings.HasSuffix(k, "Id") {
			var id string
			if json.Unmarshal(raw, &id) != nil || !identifier.MatchString(id) {
				return service.Invalid
			}
		}
	}
	if len(remaining) > 0 || json.Unmarshal(b, c) != nil {
		return service.Invalid
	}
	c.UserID = strings.ToLower(c.UserID)
	c.CodeID = strings.ToLower(c.CodeID)
	c.OrderID = strings.ToLower(c.OrderID)
	c.RequestID = strings.ToLower(c.RequestID)
	return nil
}

func cookie(req *http.Request, k string) string {
	c, err := req.Cookie(k)
	if err != nil {
		return ""
	}
	return c.Value
}

func (a *API) set(w http.ResponseWriter, k, v string, days int) {
	secure := ""
	if strings.HasPrefix(a.Origin, "https:") {
		secure = "; Secure"
	}
	w.Header().Add("Set-Cookie", fmt.Sprintf("%s=%s; Path=/; HttpOnly; SameSite=Strict; Max-Age=%d%s", k, v, days*86400, secure))
}

func (a *API) execute(w http.ResponseWriter, req *http.Request, r *service.Request, info route, action string) (any, error) {
	s := a.Service
	var c service.Command
	if info.fields == "GET" && req.Method != "GET" || info.fields != "GET" && req.Method != "POST" {
		return nil, &service.Fault{Status: 405, Reason: "invalid", Message: "Метод недоступен."}
	}
	if req.Method == "POST" {
		if err := decode(req, info.fields, &c); err != nil {
			return nil, err
		}
	}
	if !info.public && r.Actor == nil {
		return nil, service.Login
	}
	if info.admin && !r.Actor.Admin {
		return nil, service.Denied
	}
	ok := map[string]bool{"ok": true}
	switch action {
	case "request":
		return ok, s.Challenge(*r, c.Email)
	case "logout":
		if err := s.Logout(*r); err != nil {
			return nil, err
		}
		a.set(w, "plottery_access", "", 0)
		r.Actor = nil
		if r.Guest != "" {
			a.set(w, "plottery_visit", uuid.NewString(), 30)
		}
	case "verify":
		token, err := s.Verify(*r, c.Email, c.Code)
		if err != nil {
			return nil, err
		}
		r.Token = token
		a.set(w, "plottery_access", token, 7)
		if r.Guest != "" {
			a.set(w, "plottery_visit", uuid.NewString(), 30)
		}
	case "support", "observe", "partner":
		return ok, s.Public(*r, action, c)
	case "pro":
		if !r.Actor.Pro {
			return nil, &service.Fault{Status: 403, Reason: "expired", Message: "Для этого действия нужен активный Pro."}
		}
		return ok, nil
	case "admin":
		var monitor any
		if a.Monitor != nil {
			monitor = a.Monitor.Status()
		}
		return s.Dashboard(*r, monitor)
	case "session":
		return s.Session(*r)
	default:
		result, err := s.Mutate(*r, info.admin, action, c)
		if err != nil || info.admin {
			return result, err
		}
	}
	var err error
	if action != "logout" {
		r.Actor, err = s.Member(*r)
		if err != nil {
			return nil, err
		}
	}
	return s.Session(*r)
}

func (a *API) asset(w http.ResponseWriter, req *http.Request, r service.Request) int {
	if req.Method != "GET" {
		return 405
	}
	edition := req.URL.Query().Get("edition")
	user := r.Actor
	pro := user != nil && user.Pro
	switch edition {
	case "demo", "studio":
		if edition == "studio" && pro {
			w.Header().Set("Location", "/pro/")
			return 303
		}
		if r.Guest == "" {
			a.set(w, "plottery_visit", uuid.NewString(), 30)
		}
		return 204
	case "admin", "archive", "pro":
		if user != nil && (edition == "archive" || edition == "admin" && user.Admin || edition == "pro" && pro) {
			return 204
		}
		if req.URL.Query().Get("index") == "1" && (user == nil || edition == "pro") {
			w.Header().Set("Location", "/?account="+edition)
			return 303
		}
		if user == nil {
			return 401
		}
		return 403
	}
	return 404
}

func localHost(req *http.Request) bool {
	addr, ok := req.Context().Value(http.LocalAddrContextKey).(net.Addr)
	return ok && req.Host == addr.String()
}

func (a *API) ServeHTTP(w http.ResponseWriter, req *http.Request) {
	start := time.Now()
	status := 500
	path := req.URL.EscapedPath()
	id := uuid.NewString()
	defer func() {
		if a.Monitor != nil {
			a.Monitor.Record(status, time.Since(start))
		}
		if a.Log != nil {
			area := "site"
			if strings.HasPrefix(path, "/api/") {
				area = "api"
			}
			a.Log.Info("request", "kind", "http", "area", area, "id", id, "status", status, "ms", time.Since(start).Milliseconds())
		}
	}()
	h := w.Header()
	h.Set("X-Request-Id", id)
	h.Set("Cache-Control", "no-store")
	h.Set("X-Content-Type-Options", "nosniff")
	ip, _, _ := net.SplitHostPort(req.RemoteAddr)
	if !net.ParseIP(ip).IsLoopback() {
		status = 403
		w.WriteHeader(status)
		return
	}
	if path == "/internal/metrics" {
		status = 404
		if a.Monitor != nil && req.Method == "GET" && len(req.Header.Values("Origin")) == 0 && localHost(req) {
			status = 200
			h.Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
			io.WriteString(w, a.Monitor.Metrics())
			return
		}
		w.WriteHeader(status)
		return
	}
	if path == "/healthz" && req.Method == "GET" {
		if a.Service.Check(req.Context()) == nil {
			status = 200
		}
		h.Set("Content-Type", "application/json")
		w.WriteHeader(status)
		json.NewEncoder(w).Encode(map[string]bool{"ok": status == 200})
		return
	}
	if req.Host != strings.SplitN(a.Origin, "://", 2)[1] {
		status = 400
		w.WriteHeader(status)
		return
	}
	r := service.Request{Context: req.Context(), ID: id, IP: ip, Token: cookie(req, "plottery_access"), At: a.Now().UnixMilli()}
	if guest := cookie(req, "plottery_visit"); identifier.MatchString(guest) {
		r.Guest = "guest:" + service.Hash(guest)
	}
	info, known := routes[path]
	action := path[strings.LastIndex(path, "/")+1:]
	var result any
	var err error
	origin := req.Header.Values("Origin")
	if !(len(origin) == 0 && req.Method == "GET" || len(origin) == 1 && origin[0] == a.Origin) {
		err = service.Denied
	}
	for name := range req.Header {
		if name == "Forwarded" || strings.HasPrefix(name, "X-Forwarded-") {
			err = service.Denied
		}
	}
	if err == nil {
		r.Actor, err = a.Service.Member(r)
	}
	if err == nil {
		if path == "/internal/asset" {
			status = a.asset(w, req, r)
			w.WriteHeader(status)
			return
		}
		if !known {
			err = &service.Fault{Status: 404, Reason: "missing", Message: "Действие не найдено."}
		} else {
			result, err = a.execute(w, req, &r, info, action)
		}
	}
	status = 200
	if err != nil {
		var f *service.Fault
		if !errors.As(err, &f) {
			f = &service.Fault{Status: 500, Reason: "internal", Message: "Не удалось завершить действие."}
		}
		if known {
			_ = a.Service.Failure(r, action, f.Reason)
		}
		status = f.Status
		result = map[string]string{"error": f.Message}
	}
	h.Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(result)
}
