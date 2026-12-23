package service

import (
	"errors"
	"github.com/google/uuid"
	"path/filepath"
	"plottery/server/internal/store"
	"testing"
)

func TestGrantAndRefund(t *testing.T) {
	db, err := store.Open(filepath.Join(t.TempDir(), "ledger.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var otp string
	svc, err := New(db, "owner@example.test", func(_ string, code string) error { otp = code; return nil })
	if err != nil {
		t.Fatal(err)
	}
	req := Request{Context: t.Context(), At: 1800000000000}
	next := func() Request { req.ID = uuid.NewString(); return req }
	const email = "buyer@example.test"
	if err = svc.Challenge(next(), email); err != nil {
		t.Fatal(err)
	}
	req.Token, err = svc.Verify(next(), email, otp)
	if err != nil {
		t.Fatal(err)
	}
	req.Actor, err = svc.Member(req)
	if err != nil || req.Actor == nil {
		t.Fatal(err)
	}
	if _, err = svc.Mutate(next(), true, "extend", Command{}); !errors.Is(err, Denied) {
		t.Fatal("admin check", err)
	}
	if _, err = svc.Mutate(next(), false, "orders", Command{Days: 30}); err != nil {
		t.Fatal(err)
	}
	orders, err := db.Orders(t.Context(), req.Actor.ID)
	if err != nil || len(orders) != 1 {
		t.Fatal(err, orders)
	}
	payment := Command{OrderID: orders[0]["id"].(string), Reference: "test-sale", Amount: 390, Currency: "RUB"}
	req.Actor.Admin = true
	mutate := func(action string, c Command) {
		t.Helper()
		if _, err := svc.Mutate(next(), true, action, c); err != nil {
			t.Fatal(err)
		}
	}
	mutate("confirm", payment)
	mutate("confirm", payment)
	mutate("extend", Command{UserID: req.Actor.ID, Days: 150, RequestID: uuid.NewString()})
	req.At += 3 * store.Day
	mutate("refund", payment)
	mutate("refund", payment)
	user, err := svc.Member(next())
	if err != nil || user == nil || user.Expires == nil || *user.Expires != req.At+150*store.Day {
		t.Fatal("queued grant shortened", user, err)
	}
}
