package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestRejectOtherDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "foreign.sqlite")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("CREATE TABLE user_data(id INTEGER)"); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if other, err := Open(path); err == nil {
		other.Close()
		t.Fatal("accepted unrelated database")
	}
}

func TestReopenAndSnapshot(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "legacy.sqlite")
	d, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = d.Exec("INSERT INTO accounts VALUES('u','user@example.test',1);INSERT INTO sessions VALUES('s','u',2,0)"); err != nil {
		t.Fatal(err)
	}
	d.Close()
	d, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if _, err = d.Member(t.Context(), "s", 1); err != nil {
		t.Fatal(err)
	}
	dst := filepath.Join(dir, "copy.sqlite")
	if err = Snapshot(path, dst); err != nil {
		t.Fatal(err)
	}
	if err = Snapshot(path, dst); err == nil {
		t.Fatal("overwrote backup")
	}
	cp, err := Open(dst)
	if err != nil {
		t.Fatal(err)
	}
	defer cp.Close()
	var users, sessions int
	if err = cp.QueryRow("SELECT (SELECT COUNT(*) FROM accounts),(SELECT COUNT(*) FROM sessions)").Scan(&users, &sessions); err != nil || users != 1 || sessions != 0 {
		t.Fatal(err, users, sessions)
	}
}
