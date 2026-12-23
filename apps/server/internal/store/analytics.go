package store

import (
	"context"
	"database/sql"
)

const merge = ` ON CONFLICT(bucket,subject,stage) DO UPDATE SET firstAt=min(firstAt,excluded.firstAt),lastAt=max(lastAt,excluded.lastAt)`

func (d *DB) MergeVisitor(ctx context.Context, guest, user string) error {
	return d.Write(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, "INSERT INTO observations SELECT bucket,?,stage,firstAt,lastAt FROM observations WHERE subject=?"+merge, user, guest); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, "DELETE FROM observations WHERE subject=?", guest)
		return err
	})
}

func (d *DB) Observe(ctx context.Context, at int64, subject, stage string) error {
	if _, err := d.ExecContext(ctx, "DELETE FROM observations WHERE bucket<?", at/Day-30); err != nil {
		return err
	}
	_, err := d.ExecContext(ctx, "INSERT INTO observations VALUES(?,?,?,?,?)"+merge, at/Day, subject, stage, at, at)
	return err
}

type Counts map[string]int64

var Stages = []string{"visit", "studio", "style", "photo", "usb", "start", "printed", "satisfied", "retry", "plans", "usbError", "appError", "studioUsbError"}

func (d *DB) Report(ctx context.Context, from, end int64) (Counts, error) {
	counts := Counts{}
	for _, stage := range Stages {
		counts[stage] = 0
	}
	stages, err := Rows(ctx, d, `SELECT stage,COUNT(DISTINCT subject) n FROM observations
    WHERE bucket>=? AND bucket<? GROUP BY stage`, from/Day, end/Day)
	if err != nil {
		return nil, err
	}
	for _, row := range stages {
		counts[row["stage"].(string)] = row["n"].(int64)
	}
	totals, err := Rows(ctx, d, `SELECT
    COUNT(DISTINCT CASE WHEN createdAt>=? AND createdAt<? THEN userId END) ordered,
    COUNT(DISTINCT CASE WHEN paidAt>=? AND paidAt<? THEN userId END) paid,
    COUNT(DISTINCT CASE WHEN paidAt>=? AND paidAt<? AND EXISTS
      (SELECT 1 FROM orders prior WHERE prior.userId=o.userId AND prior.paidAt<o.paidAt AND prior.status='paid')
      THEN userId END) renewed,
    COALESCE(SUM(CASE WHEN paidAt>=? AND paidAt<? THEN amount ELSE 0 END),0) gross,
    COALESCE(SUM(CASE WHEN refundedAt>=? AND refundedAt<? THEN amount ELSE 0 END),0) refunded
    FROM orders o`, from, end, from, end, from, end, from, end, from, end)
	if err != nil {
		return nil, err
	}
	for k, v := range totals[0] {
		counts[k] = v.(int64)
	}
	var converted, cancelled int64
	if err = d.QueryRowContext(ctx, `SELECT COUNT(DISTINCT subject) converted FROM observations s
    JOIN orders o ON o.userId=s.subject AND o.paidAt>=s.firstAt AND o.paidAt<?
    WHERE stage='printed' AND bucket>=? AND bucket<?`, end, from/Day, end/Day).Scan(&converted); err != nil {
		return nil, err
	}
	if err = d.QueryRowContext(ctx, `SELECT COUNT(DISTINCT o.userId) cancelled FROM orders o
    JOIN events e ON e.targetId=o.id AND e.actorId=o.userId
    WHERE e.action='cancel' AND e.reason IS NULL AND e.at>=? AND e.at<?`, from, end).Scan(&cancelled); err != nil {
		return nil, err
	}
	counts["converted"] = converted
	counts["cancelled"] = cancelled
	return counts, nil
}

func (d *DB) Health(ctx context.Context, at int64) (Counts, error) {
	var waiting, missing, delivery, internal, invalid, usb int64
	if err := d.QueryRowContext(ctx, `SELECT COUNT(DISTINCT userId) waiting FROM orders WHERE status='pending' AND createdAt<=?`, at-Day).Scan(&waiting); err != nil {
		return nil, err
	}
	if err := d.QueryRowContext(ctx, `SELECT COUNT(*) missing FROM orders o WHERE o.status='paid'
    AND NOT EXISTS (SELECT 1 FROM grants g WHERE g.id='payment:'||o.id AND g.userId=o.userId)`).Scan(&missing); err != nil {
		return nil, err
	}
	if err := d.QueryRowContext(ctx, `SELECT
    COUNT(*) FILTER(WHERE reason='delivery') delivery,
    COUNT(*) FILTER(WHERE reason='internal') internal,
    COUNT(*) FILTER(WHERE action='redeem' AND reason IS NOT NULL) invalidCodes
    FROM events WHERE at>?`, at-900000).Scan(&delivery, &internal, &invalid); err != nil {
		return nil, err
	}
	if err := d.QueryRowContext(ctx, `SELECT COUNT(DISTINCT subject) usbErrors FROM observations
    WHERE bucket>=? AND lastAt>? AND stage IN ('usbError','studioUsbError')`, (at-900000)/Day, at-900000).Scan(&usb); err != nil {
		return nil, err
	}
	return Counts{"waiting": waiting, "missing": missing, "delivery": delivery, "internal": internal, "invalidCodes": invalid, "usbErrors": usb}, nil
}

func (d *DB) Insights(ctx context.Context, at int64, monitor any) (Row, error) {
	today := at / Day * Day
	first, end := today-29*Day, today+Day
	daily := make([]Counts, 30)
	for i := range daily {
		daily[i] = Counts{"at": first + int64(i)*Day, "studio": 0, "printed": 0, "paid": 0}
	}
	stages, err := Rows(ctx, d, `SELECT COUNT(*) n, stage, bucket-? i FROM observations
    WHERE bucket>=? AND bucket<? AND stage IN ('studio','printed') GROUP BY bucket,stage`, first/Day, first/Day, end/Day)
	if err != nil {
		return nil, err
	}
	for _, row := range stages {
		daily[row["i"].(int64)][row["stage"].(string)] = row["n"].(int64)
	}
	paid, err := Rows(ctx, d, `SELECT COUNT(DISTINCT userId) n, CAST((paidAt-?)/? AS INTEGER) i
    FROM orders WHERE paidAt>=? AND paidAt<? GROUP BY i`, first, Day, first, end)
	if err != nil {
		return nil, err
	}
	for _, row := range paid {
		daily[row["i"].(int64)]["paid"] = row["n"].(int64)
	}
	month, err := d.Report(ctx, first, end)
	if err != nil {
		return nil, err
	}
	current, err := d.Report(ctx, today, end)
	if err != nil {
		return nil, err
	}
	health, err := d.Health(ctx, at)
	if err != nil {
		return nil, err
	}
	return Row{"daily": daily, "month": month, "today": current, "health": health, "service": monitor}, nil
}

func (d *DB) DailyTotals(ctx context.Context, end int64) (active, failures int64, err error) {
	err = d.QueryRowContext(ctx, "SELECT COUNT(DISTINCT userId) FROM grants WHERE startsAt<? AND endsAt>=? AND revokedAt IS NULL", end, end).Scan(&active)
	if err == nil {
		err = d.QueryRowContext(ctx, "SELECT COUNT(*) FROM events WHERE at>=? AND at<? AND reason IN ('internal','delivery')", end-Day, end).Scan(&failures)
	}
	return
}
