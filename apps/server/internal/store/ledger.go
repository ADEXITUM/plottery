package store

import "database/sql"

// Ledger writes are scoped to the caller's transaction, including the audit record.

func GrantSource(tx *sql.Tx, id string) (user string, days int, err error) {
	err = tx.QueryRow("SELECT userId,days FROM grants WHERE id=?", id).Scan(&user, &days)
	return
}

func NextStart(tx *sql.Tx, at int64, user string) (start int64, err error) {
	err = tx.QueryRow("SELECT MAX(?,COALESCE(MAX(endsAt),?)) FROM grants WHERE userId=? AND revokedAt IS NULL", at, at, user).Scan(&start)
	return
}

func AddGrant(tx *sql.Tx, id, user, source string, days int, start, end int64) error {
	_, err := tx.Exec("INSERT INTO grants VALUES(?,?,?,?,?,?,NULL)", id, user, source, days, start, end)
	return err
}

func GrantInterval(tx *sql.Tx, key string) (start int64, end int64, revoked *int64, err error) {
	err = tx.QueryRow("SELECT startsAt,endsAt,revokedAt FROM grants WHERE id=?", key).Scan(&start, &end, &revoked)
	return
}

func Refund(tx *sql.Tx, at int64, id string) error {
	_, err := tx.Exec("UPDATE orders SET status='refunded',refundedAt=? WHERE id=?", at, id)
	return err
}

func RevokeGrant(tx *sql.Tx, at int64, key string) error {
	_, err := tx.Exec("UPDATE grants SET revokedAt=? WHERE id=?", at, key)
	return err
}

func ShiftGrants(tx *sql.Tx, delta int64, user string, after int64) error {
	_, err := tx.Exec("UPDATE grants SET startsAt=startsAt-?,endsAt=endsAt-? WHERE userId=? AND revokedAt IS NULL AND startsAt>=?", delta, delta, user, after)
	return err
}

type Order struct {
	UserID, Status, Currency string
	Amount, Days             int
	Reference                *string
}

func FindOrder(tx *sql.Tx, id string) (Order, error) {
	var order Order
	err := tx.QueryRow("SELECT userId,status,amount,currency,reference,days FROM orders WHERE id=?", id).Scan(&order.UserID, &order.Status, &order.Amount, &order.Currency, &order.Reference, &order.Days)
	return order, err
}

func Cancel(tx *sql.Tx, id string) error {
	_, err := tx.Exec("UPDATE orders SET status='cancelled' WHERE id=?", id)
	return err
}

func UsedReference(tx *sql.Tx, reference string) (exists bool, err error) {
	err = tx.QueryRow("SELECT EXISTS(SELECT 1 FROM orders WHERE reference=?)", reference).Scan(&exists)
	return
}

func Pay(tx *sql.Tx, at int64, ref, id string) error {
	_, err := tx.Exec("UPDATE orders SET status='paid',paidAt=?,reference=? WHERE id=?", at, ref, id)
	return err
}

func Batch(tx *sql.Tx, id string) (label string, days int, count int, err error) {
	err = tx.QueryRow("SELECT label,days,count FROM batches WHERE id=?", id).Scan(&label, &days, &count)
	return
}

func AddBatch(tx *sql.Tx, id, label string, days int, at int64, count int) error {
	_, err := tx.Exec("INSERT INTO batches VALUES(?,?,?,?,?)", id, label, days, at, count)
	return err
}

func AddCode(tx *sql.Tx, id, batch, digest, hint string) error {
	_, err := tx.Exec("INSERT INTO codes VALUES(?,?,?,?,'available',NULL,NULL)", id, batch, digest, hint)
	return err
}

func Code(tx *sql.Tx, digest string) (id string, state string, user *string, days int, err error) {
	err = tx.QueryRow("SELECT c.id,c.status,c.userId,b.days FROM codes c JOIN batches b ON b.id=c.batchId WHERE c.digest=?", digest).Scan(&id, &state, &user, &days)
	return
}

func Redeem(tx *sql.Tx, user string, at int64, id string) error {
	_, err := tx.Exec("UPDATE codes SET status='redeemed',userId=?,redeemedAt=? WHERE id=?", user, at, id)
	return err
}

func Place(tx *sql.Tx, id, user string, days, amount int, currency string, at int64) (sql.Result, error) {
	return tx.Exec("INSERT INTO orders VALUES(?,?,?,?,?,'pending',?,NULL,NULL,NULL) ON CONFLICT(userId,days) WHERE status='pending' DO NOTHING", id, user, days, amount, currency, at)
}

func CodeState(tx *sql.Tx, id string) (state string, err error) {
	err = tx.QueryRow("SELECT status FROM codes WHERE id=?", id).Scan(&state)
	return
}

func RevokeCode(tx *sql.Tx, id string) error {
	_, err := tx.Exec("UPDATE codes SET status='revoked' WHERE id=?", id)
	return err
}

func Account(tx *sql.Tx, id string) (exists int, err error) {
	err = tx.QueryRow("SELECT 1 FROM accounts WHERE id=?", id).Scan(&exists)
	return
}

func Terminate(tx *sql.Tx, at int64, user string) error {
	_, err := tx.Exec("UPDATE grants SET revokedAt=? WHERE userId=? AND endsAt>? AND revokedAt IS NULL", at, user, at)
	return err
}
