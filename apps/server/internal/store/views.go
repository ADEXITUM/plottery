package store

import "context"

func (d *DB) Orders(ctx context.Context, account string) ([]Row, error) {
	return Rows(ctx, d, `SELECT id,days,amount,currency,status,createdAt,paidAt,refundedAt
 FROM orders WHERE userId=? ORDER BY rowid DESC`, account)
}

var projections = map[string]string{
	"accounts": `
    SELECT a.id,a.email,a.createdAt,MAX(g.endsAt) AS expiresAt FROM accounts a
    LEFT JOIN grants g ON g.userId=a.id AND g.revokedAt IS NULL GROUP BY a.id ORDER BY a.rowid DESC
  `,
	"orders": `
    SELECT o.*,a.email FROM orders o JOIN accounts a ON a.id=o.userId ORDER BY o.rowid DESC
  `,
	"batches": `
    SELECT b.*,SUM(c.status='redeemed') AS redeemed,SUM(c.status='available') AS available,
      SUM(c.status='revoked') AS revoked
    FROM batches b JOIN codes c ON b.id=c.batchId GROUP BY b.id ORDER BY b.rowid DESC
  `,
	"codes":    `SELECT id,batchId,hint,status,userId,redeemedAt FROM codes ORDER BY rowid DESC`,
	"events":   `SELECT * FROM events ORDER BY rowid DESC LIMIT 200`,
	"partners": "SELECT * FROM partner_requests ORDER BY createdAt DESC LIMIT 200",
	"support":  "SELECT * FROM support_requests ORDER BY id DESC LIMIT 200",
}

func (d *DB) Dashboard(ctx context.Context) (map[string][]Row, error) {
	tx, err := d.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	lists := map[string][]Row{}
	for name, query := range projections {
		list, err := Rows(ctx, tx, query)
		if err != nil {
			return nil, err
		}
		lists[name] = list
	}
	return lists, tx.Commit()
}

func (d *DB) Failures(ctx context.Context, since int64) (int64, error) {
	var n int64
	err := d.QueryRowContext(ctx, "SELECT COUNT(*) FROM events WHERE at>? AND reason IS NOT NULL", since).Scan(&n)
	return n, err
}

func (d *DB) Partner(ctx context.Context, email, model string, quantity int, lang string, at int64) error {
	_, err := d.ExecContext(ctx, "INSERT OR IGNORE INTO partner_requests VALUES(?,?,?,?,?)", email, model, quantity, lang, at)
	return err
}

func (d *DB) Support(ctx context.Context, email, model, message string, at int64) error {
	_, err := d.ExecContext(ctx, "INSERT INTO support_requests(email,model,message,createdAt) VALUES(?,?,?,?)", email, model, message, at)
	return err
}
