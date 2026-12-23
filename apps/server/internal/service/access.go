package service

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"regexp"
	"strings"

	"plottery/server/internal/store"
)

type Fault struct {
	Status          int
	Reason, Message string
}

func (f *Fault) Error() string { return f.Message }

var Invalid = &Fault{400, "invalid", "Проверьте поля запроса."}
var Denied = &Fault{403, "denied", "Нет доступа."}
var Login = &Fault{401, "denied", "Войдите по электронной почте."}

type Service struct {
	db    *store.DB
	owner string
	send  func(string, string) error
	key   []byte
}

type User struct {
	store.Member
	Pro bool `json:"pro"`
}

type Request struct {
	context.Context
	ID, IP, Token, Guest string
	At                   int64
	Actor                *User
}

func (r Request) ActorID() any {
	if r.Actor == nil {
		return nil
	}
	return r.Actor.ID
}

func (r Request) Audit(q store.Query, action string, target, reason any) error {
	return store.Log(r, q, r.ID, r.At, action, r.ActorID(), target, reason)
}

func New(db *store.DB, owner string, send func(string, string) error) (*Service, error) {
	owner = normalize(owner)
	if owner != "" && !validEmail(owner) {
		return nil, Invalid
	}
	err := db.DemoteExcept(owner)
	key := make([]byte, 32)
	rand.Read(key)
	return &Service{db, owner, send, key}, err
}

func Hash(v string) string      { return fmt.Sprintf("%x", sha256.Sum256([]byte(v))) }
func normalize(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

var emailRE = regexp.MustCompile(`^[a-z0-9_+-]+(\.[a-z0-9_+-]+)*@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$`)

func validEmail(e string) bool { return len(e) <= 254 && emailRE.MatchString(e) }
func (s *Service) digest(email, code string) string {
	mac := hmac.New(sha256.New, s.key)
	mac.Write([]byte(email + "\n" + code))
	return hex.EncodeToString(mac.Sum(nil))
}

func (s *Service) Member(r Request) (*User, error) {
	if r.Token == "" {
		return nil, nil
	}
	member, err := s.db.Member(r, Hash(r.Token), r.At)
	u := User{Member: member}
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	u.Admin = u.Admin && u.Email == s.owner
	u.Pro = u.Expires != nil && *u.Expires > r.At
	return &u, err
}

func (s *Service) limit(r Request, key string, n int) error {
	hits, err := s.db.Hit(r, Hash(key), r.At, r.At+900000)
	if err != nil {
		return err
	}
	if hits > n {
		return &Fault{429, "limit", "Слишком много попыток. Повторите через 15 минут."}
	}
	return nil
}

func (s *Service) Challenge(r Request, email string) error {
	email = normalize(email)
	if !validEmail(email) {
		return Invalid
	}
	if err := s.limit(r, "request:"+r.IP, 40); err != nil {
		return err
	}
	if err := s.limit(r, "mail:"+email, 4); err != nil {
		return err
	}
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return err
	}
	code := fmt.Sprintf("%06d", n)
	digest := s.digest(email, code)
	if err = s.db.Challenge(r, email, digest, r.At, r.At+600000); err != nil {
		return err
	}
	if s.send == nil || s.send(email, code) != nil {
		if err := s.db.Discard(email, digest); err != nil {
			return err
		}
		return &Fault{503, "delivery", "Не удалось доставить код. Повторите попытку позже."}
	}
	return r.Audit(s.db, "request", nil, nil)
}

var otpRE = regexp.MustCompile(`^[0-9]{6}$`)

func (s *Service) Verify(r Request, email, code string) (string, error) {
	email = normalize(email)
	if !validEmail(email) {
		return "", Invalid
	}
	if err := s.limit(r, "verify:"+r.IP, 80); err != nil {
		return "", err
	}
	if !otpRE.MatchString(code) {
		return "", Invalid
	}
	raw := make([]byte, 32)
	rand.Read(raw)
	token := hex.EncodeToString(raw)
	var id string
	err := s.db.Write(r, func(tx *sql.Tx) error {
		digest, err := store.Attempt(tx, email, r.At, 5)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		// A failed verification consumes one attempt, so commit before returning 401.
		if !hmac.Equal([]byte(digest), []byte(s.digest(email, code))) {
			return nil
		}
		id, err = store.SignIn(tx, email, Hash(r.Token), Hash(token), r.At, r.At+7*store.Day, email == s.owner)
		if err != nil {
			return err
		}
		r.Actor = &User{Member: store.Member{ID: id}}
		return r.Audit(tx, "verify", nil, nil)
	})
	if err != nil {
		return "", err
	}
	if id == "" {
		return "", &Fault{401, "invalid", "Код неверный или истёк. Запросите новый код."}
	}
	if r.Guest != "" {
		_ = s.db.MergeVisitor(r, r.Guest, id)
	}
	return token, nil
}

func (s *Service) Logout(r Request) error {
	return s.db.Write(r, func(tx *sql.Tx) error {
		if err := store.SignOut(tx, Hash(r.Token)); err != nil {
			return err
		}
		return r.Audit(tx, "logout", nil, nil)
	})
}

func (s *Service) Check(ctx context.Context) error { return s.db.Check(ctx) }
func (s *Service) Failure(r Request, action, reason string) error {
	return r.Audit(s.db, action, nil, reason)
}
