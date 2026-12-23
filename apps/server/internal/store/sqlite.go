package store

import (
	"context"
	"database/sql"
	_ "embed"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var schema string

//go:embed extensions.sql
var extensions string

type DB struct{ *sql.DB }
type Row = map[string]any
type Query interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}

func connect(path, mode string) (*sql.DB, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	name := filepath.ToSlash(abs)
	if name[0] != '/' {
		name = "/" + name
	}
	u := url.URL{Scheme: "file", Path: name, RawQuery: "mode=" + mode + "&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)&_pragma=trusted_schema(0)&_txlock=immediate"}
	db, err := sql.Open("sqlite", u.String())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	return db, nil
}

func Open(path string) (*DB, error) {
	// Restrict newly created ledgers even when the parent directory is shared.
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err == nil {
		if err = file.Close(); err != nil {
			return nil, err
		}
	} else if !os.IsExist(err) {
		return nil, err
	}
	raw, err := connect(path, "rw")
	if err != nil {
		return nil, err
	}
	db := &DB{raw}
	ctx := context.Background()
	err = db.Write(ctx, func(tx *sql.Tx) error {
		var n int
		if err := tx.QueryRow("SELECT count(*) FROM sqlite_master").Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			if _, err := tx.Exec(schema); err != nil {
				return err
			}
		}
		if err := check(tx); err != nil {
			return err
		}
		_, err := tx.Exec(extensions)
		return err
	})
	if err != nil {
		raw.Close()
		return nil, err
	}
	return db, nil
}

func check(db Query) error {
	var app, version int
	for k, v := range map[string]*int{"application_id": &app, "user_version": &version} {
		if err := db.QueryRowContext(context.Background(), "PRAGMA "+k).Scan(v); err != nil {
			return err
		}
	}
	if app != 0x504c5459 || version != 1 {
		return errors.New("unknown Plottery ledger version")
	}
	return nil
}

func (d *DB) Write(ctx context.Context, fn func(*sql.Tx) error) error {
	tx, err := d.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

// Rows preserves SQL aliases and NULLs in read-only dashboard projections.
func Rows(ctx context.Context, q Query, query string, args ...any) ([]Row, error) {
	rs, err := q.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	cols, err := rs.Columns()
	if err != nil {
		return nil, err
	}
	out := []Row{}
	values := make([]any, len(cols))
	ptrs := make([]any, len(cols))
	for i := range values {
		ptrs[i] = &values[i]
	}
	for rs.Next() {
		if err := rs.Scan(ptrs...); err != nil {
			return nil, err
		}
		r := Row{}
		for i, k := range cols {
			r[k] = values[i]
		}
		out = append(out, r)
	}
	return out, rs.Err()
}

func verify(db *sql.DB) error {
	if err := check(db); err != nil {
		return err
	}
	var ok string
	var count int
	if err := db.QueryRow("PRAGMA integrity_check").Scan(&ok); err != nil {
		return err
	}
	if err := db.QueryRow("SELECT count(*) FROM pragma_foreign_key_check").Scan(&count); err != nil {
		return err
	}
	if ok != "ok" || count != 0 {
		return errors.New("invalid SQLite snapshot")
	}
	return nil
}

// Snapshot is also used for restore. Never overwrite an existing ledger.
func Snapshot(source, dest string) (err error) {
	db, err := connect(source, "ro")
	if err != nil {
		return err
	}
	defer db.Close()
	if err = verify(db); err != nil {
		return err
	}
	f, err := os.OpenFile(dest, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			os.Remove(dest)
		}
	}()
	if err = f.Close(); err != nil {
		return err
	}
	if _, err = db.Exec("VACUUM INTO ?", dest); err != nil {
		return err
	}
	cp, err := connect(dest, "rw")
	if err != nil {
		return err
	}
	defer cp.Close()
	if _, err = cp.Exec("PRAGMA secure_delete=ON; DELETE FROM challenges; DELETE FROM sessions; DELETE FROM rates; VACUUM"); err != nil {
		return err
	}
	return verify(cp)
}

const Day = int64(24 * time.Hour / time.Millisecond)
