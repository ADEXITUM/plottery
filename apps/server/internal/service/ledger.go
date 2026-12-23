package service

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"regexp"
	"strings"

	"github.com/google/uuid"
	"plottery/server/internal/store"
)

type Plan struct {
	Days     int    `json:"days"`
	Amount   int    `json:"amount"`
	Currency string `json:"currency"`
}

var plans = []Plan{{30, 390, "RUB"}, {150, 1190, "RUB"}}

func plan(days int) (Plan, error) {
	for _, p := range plans {
		if p.Days == days {
			return p, nil
		}
	}
	return Plan{}, &Fault{400, "invalid", "Выберите действующий тариф."}
}

var alreadyCancelled = errors.New("order already cancelled")
var missing = &Fault{404, "missing", "Запись не найдена."}
var conflict = &Fault{409, "conflict", "Для этой записи действие недоступно. Обновите данные."}

func found(err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return missing
	}
	return err
}

var referenceRE = regexp.MustCompile(`^[a-zA-Z0-9._:-]{4,80}$`)
var labelRE = regexp.MustCompile(`^[\p{L}\p{N} ._()-]{1,64}$`)
var codeRE = regexp.MustCompile(`^PLT[A-F0-9]{24}$`)
var separators = regexp.MustCompile(`[\s-]`)

type Command struct {
	Days, Amount, Count, Quantity                                        int
	UserID, OrderID, CodeID, RequestID, Label, Code, Currency, Reference string
	Email, Model, Message, Language, Stage                               string
}

type Result struct {
	OK        bool      `json:"ok"`
	BatchID   string    `json:"batchId,omitempty"`
	Codes     *[]string `json:"codes,omitempty"`
	Duplicate bool      `json:"duplicate,omitempty"`
}

// Each source has its own idempotency key. A revoked grant is never recreated.
func grant(tx *sql.Tx, at int64, user, source, key string, days int) error {
	id := source + ":" + key

	previous, duration, err := store.GrantSource(tx, id)
	if err == nil {
		if previous != user || duration != days {
			return conflict
		}
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}

	start, err := store.NextStart(tx, at, user)
	if err != nil {
		return err
	}
	return store.AddGrant(tx, id, user, source, days, start, start+int64(days)*store.Day)
}

func refund(tx *sql.Tx, at int64, user, id string) error {
	key := "payment:" + id
	start, end, revoked, err := store.GrantInterval(tx, key)
	if err != nil {
		return found(err)
	}
	if err := store.Refund(tx, at, id); err != nil {
		return err
	}
	// Shift queued intervals by the unused portion only.
	left := end - max(at, start)
	if revoked != nil || left <= 0 {
		return nil
	}
	if err := store.RevokeGrant(tx, at, key); err != nil {
		return err
	}
	return store.ShiftGrants(tx, left, user, end)
}

func (c Command) changeOrder(tx *sql.Tx, r Request, admin bool, action string) error {
	order, err := store.FindOrder(tx, c.OrderID)
	if err != nil {
		return found(err)
	}
	if !admin && order.UserID != r.Actor.ID {
		return missing
	}
	switch action {
	case "cancel":
		if order.Status == "cancelled" {
			return alreadyCancelled
		}
		if order.Status != "pending" {
			return conflict
		}
		err = store.Cancel(tx, c.OrderID)
	case "refund":
		if order.Status == "refunded" {
			return nil
		}
		if order.Status != "paid" {
			return conflict
		}
		return refund(tx, r.At, order.UserID, c.OrderID)
	case "confirm":
		if !referenceRE.MatchString(c.Reference) {
			return &Fault{400, "invalid", "Введите номер операции длиной от 4 до 80 знаков."}
		}
		if order.Amount != c.Amount || order.Currency != c.Currency {
			return &Fault{400, "invalid", "Сумма или валюта не совпадает с заказом."}
		}
		if order.Status == "paid" && order.Reference != nil && *order.Reference == c.Reference {
			return nil
		}
		if order.Status != "pending" {
			return conflict
		}

		exists, err := store.UsedReference(tx, c.Reference)
		if err != nil {
			return err
		}
		if exists {
			return &Fault{409, "conflict", "Операция уже привязана к другому заказу."}
		}
		if err = store.Pay(tx, r.At, c.Reference, c.OrderID); err != nil {
			return err
		}
		return grant(tx, r.At, order.UserID, "payment", c.OrderID, order.Days)
	}
	return err
}

func (c Command) batch(tx *sql.Tx, at int64, out *Result) error {
	if _, err := plan(c.Days); err != nil {
		return err
	}
	label := strings.TrimSpace(c.Label)
	if !labelRE.MatchString(label) || c.Count < 1 || c.Count > 100 {
		return Invalid
	}
	codes := []string{}
	out.BatchID = c.RequestID
	out.Codes = &codes

	l, days, count, err := store.Batch(tx, c.RequestID)
	if err == nil {
		if days != c.Days || l != label || count != c.Count {
			return conflict
		}
		out.Duplicate = true
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err = store.AddBatch(tx, c.RequestID, label, c.Days, at, c.Count); err != nil {
		return err
	}
	for range c.Count {
		b := make([]byte, 12)
		rand.Read(b)
		raw := strings.ToUpper(hex.EncodeToString(b))
		if err = store.AddCode(tx, uuid.NewString(), c.RequestID, Hash(raw), raw[20:]); err != nil {
			return err
		}
		value := "PLT"
		for i := 0; i < len(raw); i += 4 {
			value += "-" + raw[i:i+4]
		}
		codes = append(codes, value)
	}
	return nil
}

func redeem(tx *sql.Tx, r Request, code string) (string, error) {
	v := separators.ReplaceAllString(strings.ToUpper(code), "")
	if !codeRE.MatchString(v) {
		return "", &Fault{400, "invalid", "Проверьте формат кода активации."}
	}

	id, state, user, days, err := store.Code(tx, Hash(v[3:]))
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	if state == "redeemed" && user != nil && *user == r.Actor.ID {
		return id, nil
	}
	if state != "available" {
		return "", &Fault{409, "conflict", "Код не найден, отозван или уже использован."}
	}
	if err = store.Redeem(tx, r.Actor.ID, r.At, id); err != nil {
		return "", err
	}
	return id, grant(tx, r.At, r.Actor.ID, "activation", id, days)
}

func (s *Service) Mutate(r Request, admin bool, action string, c Command) (Result, error) {
	out := Result{OK: true}
	if r.Actor == nil {
		return Result{}, Login
	}
	if admin && !r.Actor.Admin {
		return Result{}, Denied
	}
	if !admin && action != "orders" && action != "cancel" && action != "redeem" {
		return Result{}, Denied
	}
	if action == "redeem" {
		if err := s.limit(r, "redeem:"+r.Actor.ID, 12); err != nil {
			return Result{}, err
		}
	}
	err := s.db.Write(r, func(tx *sql.Tx) error {
		var target string
		var err error
		switch action {
		case "orders":
			p, e := plan(c.Days)
			if e != nil {
				return e
			}
			target = uuid.NewString()
			var res sql.Result
			res, err = store.Place(tx, target, r.Actor.ID, p.Days, p.Amount, p.Currency, r.At)
			if err == nil {
				n, e := res.RowsAffected()
				if n == 0 || e != nil {
					return e
				}
			}
		case "confirm", "cancel", "refund":
			target = c.OrderID
			err = c.changeOrder(tx, r, admin, action)
			if errors.Is(err, alreadyCancelled) {
				return nil
			}
		case "batch":
			target = c.RequestID
			err = c.batch(tx, r.At, &out)
		case "redeem":
			target, err = redeem(tx, r, c.Code)
		case "revoke":
			target = c.CodeID

			state, e := store.CodeState(tx, target)
			if e != nil {
				return found(e)
			}
			if state == "redeemed" {
				return &Fault{409, "conflict", "Код уже использован."}
			}
			err = store.RevokeCode(tx, target)
		case "extend", "terminate":
			target = c.UserID

			_, e := store.Account(tx, target)
			if e != nil {
				return found(e)
			}
			if action == "extend" {
				if _, e := plan(c.Days); e != nil {
					return e
				}
				err = grant(tx, r.At, target, "manual", c.RequestID, c.Days)
			} else {
				err = store.Terminate(tx, r.At, target)
			}
		default:
			return Invalid
		}
		if err != nil {
			return err
		}
		return r.Audit(tx, action, target, nil)
	})
	return out, err
}
