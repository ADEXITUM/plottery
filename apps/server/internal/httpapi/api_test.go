package httpapi

import (
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"plottery/server/internal/service"
	"plottery/server/internal/store"
)

func TestStandalone(t *testing.T) {
	db, err := store.Open(filepath.Join(t.TempDir(), "v1.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	svc, err := service.New(db, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	a := API{Service: svc, Origin: "http://127.0.0.1:4320", Now: time.Now}
	for _, tc := range []struct {
		method, path, body string
		status             int
	}{
		{"GET", "/healthz", "", 200}, {"GET", "/api/access/session", "", 200},
		{"GET", "/", "", 404}, {"GET", "/admin/", "", 404}, {"GET", "/internal/asset?edition=admin", "", 401},
		{"GET", "/internal/asset?edition=pro", "", 401}, {"GET", "/internal/asset?edition=archive", "", 401},
		{"GET", "/internal/asset?edition=demo", "", 204},
		{"GET", "/api/admin", "", 401}, {"GET", "/api/access/pro", "", 401},
		{"POST", "/api/access/request", `{"email":"user@example.test"}`, 503},
		{"POST", "/api/access/support", `{"email":"user@example.test","model":"A","message":"ok","admin":true}`, 400},
		{"POST", "/api/access/request", `{"email":"user@example.test","email":"second@example.test"}`, 400},
	} {
		req := httptest.NewRequest(tc.method, a.Origin+tc.path, strings.NewReader(tc.body))
		req.RemoteAddr = "127.0.0.1:4322"
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", a.Origin)
		res := httptest.NewRecorder()
		a.ServeHTTP(res, req)
		if res.Code != tc.status {
			t.Errorf("%s %s got %d expected %d", tc.method, tc.path, res.Code, tc.status)
		}
	}

}
