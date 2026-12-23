package service

import (
	"regexp"
	"slices"
	"strings"
	"unicode/utf16"

	"plottery/server/internal/store"
)

func (s *Service) Session(r Request) (store.Row, error) {
	orders := []store.Row{}
	if r.Actor != nil {
		var err error
		orders, err = s.db.Orders(r, r.Actor.ID)
		if err != nil {
			return nil, err
		}
	}
	return store.Row{"user": r.Actor, "plans": plans, "orders": orders}, nil
}

func (s *Service) Dashboard(r Request, monitor any) (store.Row, error) {
	if r.Actor == nil || !r.Actor.Admin {
		return nil, Denied
	}
	data := store.Row{}
	sums := store.Counts{"accounts": 0, "active": 0, "pending": 0, "paid": 0, "refunded": 0, "net": 0, "redeemed": 0, "available": 0}
	lists, err := s.db.Dashboard(r)
	if err != nil {
		return nil, err
	}
	for name, list := range lists {
		for _, row := range list {
			switch name {
			case "accounts":
				expires, _ := row["expiresAt"].(int64)
				row["pro"] = expires > r.At
				row["admin"] = row["email"] == s.owner
				sums["accounts"]++
				if expires > r.At {
					sums["active"]++
				}
			case "orders":
				switch row["status"] {
				case "paid":
					sums["paid"]++
					sums["net"] += row["amount"].(int64)
				case "pending":
					sums["pending"]++
				case "refunded":
					sums["refunded"] += row["amount"].(int64)
				}
			case "batches":
				for _, k := range []string{"redeemed", "available"} {
					sums[k] += row[k].(int64)
				}
			case "events":
				row["ok"] = row["reason"] == nil
			}
		}
		data[name] = list
	}
	failures, err := s.db.Failures(r, r.At-store.Day)
	if err != nil {
		return nil, err
	}
	sums["errors"] = failures
	data["summary"] = sums
	insights, err := s.db.Insights(r, r.At, monitor)
	data["insights"] = insights
	return data, err
}

var modelControl = regexp.MustCompile(`[\x00-\x1f]`)
var messageControl = regexp.MustCompile(`[\x00-\x08\x0b\x0c\x0e-\x1f]`)

func (s *Service) Public(r Request, action string, c Command) error {
	if action == "observe" {
		if err := s.limit(r, "stats:"+r.IP, 1500); err != nil {
			return err
		}
		subject := r.Guest
		if r.Actor != nil {
			subject = r.Actor.ID
		}
		if subject == "" || !slices.Contains(store.Stages, c.Stage) {
			return Invalid
		}
		return s.db.Observe(r, r.At, subject, c.Stage)
	}
	if err := s.limit(r, action+":"+r.IP, 10); err != nil {
		return err
	}
	email, model := normalize(c.Email), strings.TrimSpace(c.Model)
	if !validEmail(email) || model == "" || len(utf16.Encode([]rune(c.Model))) > 120 || modelControl.MatchString(c.Model) {
		return Invalid
	}
	if action == "partner" {
		if c.Quantity < 1 || c.Quantity > 100000 || !slices.Contains([]string{"ru", "en", "zh"}, c.Language) {
			return Invalid
		}
		return s.db.Partner(r, email, model, c.Quantity, c.Language, r.At)
	}
	message := strings.TrimSpace(c.Message)
	if action != "support" || message == "" || len(utf16.Encode([]rune(c.Message))) > 600 || messageControl.MatchString(c.Message) {
		return Invalid
	}
	return s.db.Support(r, email, model, message, r.At)
}
