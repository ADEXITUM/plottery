package plotter

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"strings"
	"time"

	"plottery.local/agent/internal/sheet"
)

type SpreadStatus struct {
	LeftDigest  string `json:"leftDigest"`
	RightDigest string `json:"rightDigest"`
	LeftPage    int    `json:"leftPage"`
	LeftParked  bool   `json:"leftParked"`
	LeftSeconds int    `json:"leftSeconds"`
}

func (s SpreadStatus) beforeRight() bool { return s.LeftPage > 0 && !s.LeftParked }

func readPage(raw, speed string) (*sheet.Job, error) {
	if speed != "standard" && speed != "fast" {
		return nil, errors.New("выберите обычную или быструю скорость печати")
	}
	job, err := sheet.Read(strings.NewReader(raw))
	if err != nil {
		return nil, err
	}
	if job.Version != 2 || job.Home == nil || *job.Home != sheet.PagePark || job.UprightHatch {
		return nil, errors.New("для печати страницы нужно свободное место для парковки вверху справа (X200 Y30)")
	}
	return job, nil
}

// PrintSpread reserves one run and the wire for both byte-exact pages. No client event starts the right page.
func (d *Service) PrintSpread(left, right, speed string, onParked func(Status)) error {
	a, err := readPage(left, speed)
	if err != nil {
		return fmt.Errorf("левая страница: %w", err)
	}
	b, err := readPage(right, speed)
	if err != nil {
		return fmt.Errorf("правая страница: %w", err)
	}
	if !sheet.SameOpenSpread(a, b) || a.Page == nil || b.Page == nil ||
		a.Page.Single || b.Page.Single || a.Page.Number+1 != b.Page.Number || a.Page.Total != b.Page.Total || a.Page.End != b.Page.End ||
		a.Page.Side != "" || b.Page.Side != "" {
		return errors.New("нужны соседние страницы одного неподвижного разворота слева направо")
	}
	ha, hb := sha256.Sum256([]byte(left)), sha256.Sum256([]byte(right))
	return d.start("print", func(ctx context.Context) (string, error) {
		if d.panel == nil || !d.panel.bound || !d.liftReady {
			return "", errors.New("проверьте положение и подъём ручки")
		}
		for _, job := range []*sheet.Job{a, b} {
			if err := d.panel.s.corners.checkJob(job); err != nil {
				return "", fmt.Errorf("страница %d: %w", job.Page.Number, err)
			}
			if _, err := d.pageDepth(job.Face, true); err != nil {
				return "", fmt.Errorf("страница %d: %w", job.Page.Number, err)
			}
		}
		d.mu.Lock()
		d.state.Spread = SpreadStatus{LeftPage: a.Page.Number, LeftDigest: fmt.Sprintf("%x", ha), RightDigest: fmt.Sprintf("%x", hb)}
		d.mu.Unlock()
		message, err := d.runPage(a, ha, true, speed)
		if err != nil {
			return "", err
		}
		d.mu.Lock()
		d.logLocked(message)
		d.state.Spread.LeftParked = true
		d.state.Spread.LeftSeconds = int(time.Since(d.started) / time.Second)
		d.publishPosition()
		paused := d.state.PausePending
		d.mu.Unlock()
		// Deliver proof of parking before any right-side writes, even on a fast transport.
		if onParked != nil {
			onParked(d.Status())
		}
		if paused {
			if err := d.waitForResume(); err != nil {
				return "", motionError(err)
			}
		}
		d.mu.Lock()
		if err := ctx.Err(); err != nil {
			d.mu.Unlock()
			return "", err
		}
		d.started = time.Now()
		d.state.Page, d.state.Face, d.state.JobDigest = b.Page.Number, b.Face, d.state.Spread.RightDigest
		d.state.Sent, d.state.Strokes, d.state.AcceptedMoves, d.state.TotalMoves = 0, len(b.Strokes), 0, 0
		d.state.Returning = false
		d.mu.Unlock()
		return d.runPage(b, hb, true, speed)
	})
}
