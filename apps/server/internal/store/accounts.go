package store

import (
	"context"
	"database/sql"

	"github.com/google/uuid"
)

func Log(ctx context.Context, q Query, id string, at int64, action string, actor, target, reason any) error {
	_, err := q.ExecContext(ctx, "INSERT INTO events VALUES(?,?,?,?,?,?)", id, at, action, actor, target, reason)
	return err
}

func (d *DB) Check(ctx context.Context) error {
	var count int
	return d.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM accounts)").Scan(&count)
}

func (d *DB) DemoteExcept(owner string) error {
	_, err := d.Exec("UPDATE sessions SET admin=0 WHERE admin=1 AND userId NOT IN (SELECT id FROM accounts WHERE email=?)", owner)
	return err
}

type Member struct {
	ID      string `json:"id"`
	Email   string `json:"email"`
	Created int64  `json:"createdAt"`
	Admin   bool   `json:"admin"`
	Expires *int64 `json:"expiresAt"`
}

func (d *DB) Member(ctx context.Context, digest string, at int64) (Member, error) {
	var u Member
	err := d.QueryRowContext(ctx, `SELECT a.id,a.email,a.createdAt,s.admin,
 (SELECT MAX(endsAt) FROM grants WHERE userId=a.id AND revokedAt IS NULL)
 FROM accounts a JOIN sessions s ON a.id=s.userId WHERE s.digest=? AND s.expiresAt>?`, digest, at).Scan(&u.ID, &u.Email, &u.Created, &u.Admin, &u.Expires)
	return u, err
}

func (d *DB) Hit(ctx context.Context, key string, at, expires int64) (int, error) {
	if _, err := d.ExecContext(ctx, "DELETE FROM rates WHERE expiresAt<=?", at); err != nil {
		return 0, err
	}
	var hits int
	err := d.QueryRowContext(ctx, `INSERT INTO rates VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET hits=hits+1 RETURNING hits`, key, expires).Scan(&hits)
	return hits, err
}

func (d *DB) Challenge(ctx context.Context, email, digest string, at, expires int64) error {
	if _, err := d.ExecContext(ctx, "DELETE FROM challenges WHERE expiresAt<=?", at); err != nil {
		return err
	}
	_, err := d.ExecContext(ctx, "INSERT OR REPLACE INTO challenges VALUES(?,?,?,0)", email, digest, expires)
	return err
}

func (d *DB) Discard(email, digest string) error {
	_, err := d.Exec("DELETE FROM challenges WHERE email=? AND digest=?", email, digest)
	return err
}

func Attempt(tx *sql.Tx, email string, at int64, limit int) (string, error) {
	var digest string
	err := tx.QueryRow("UPDATE challenges SET attempts=attempts+1 WHERE email=? AND attempts<? AND expiresAt>? RETURNING digest", email, limit, at).Scan(&digest)
	return digest, err
}

func SignIn(tx *sql.Tx, email, old, digest string, at, expires int64, admin bool) (string, error) {
	if _, err := tx.Exec("DELETE FROM challenges WHERE email=?", email); err != nil {
		return "", err
	}
	if _, err := tx.Exec("INSERT OR IGNORE INTO accounts VALUES(?,?,?)", uuid.NewString(), email, at); err != nil {
		return "", err
	}
	var id string
	if err := tx.QueryRow("SELECT id FROM accounts WHERE email=?", email).Scan(&id); err != nil {
		return "", err
	}
	if _, err := tx.Exec("DELETE FROM sessions WHERE expiresAt<=? OR digest=?", at, old); err != nil {
		return "", err
	}
	_, err := tx.Exec("INSERT INTO sessions VALUES(?,?,?,?)", digest, id, expires, admin)
	return id, err
}

func SignOut(tx *sql.Tx, digest string) error {
	_, err := tx.Exec("DELETE FROM sessions WHERE digest=?", digest)
	return err
}
