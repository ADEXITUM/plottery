package plotter

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"strings"

	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

func (d *Service) CheckStart(raw string) error       { return d.startPage(raw, false, "standard") }
func (d *Service) PrintPage(raw, speed string) error { return d.startPage(raw, true, speed) }

// Validate before reserving the port. The exact byte sequence identifies a checked start.
func (d *Service) startPage(raw string, print bool, speed string) error {
	if speed != "standard" && speed != "fast" {
		return errors.New("выберите обычную или быструю скорость печати")
	}
	job, err := sheet.Read(strings.NewReader(raw))
	if err != nil {
		return err
	}
	if job.Version != 2 || job.Home == nil || *job.Home != sheet.DesktopPark || job.UprightHatch {
		return errors.New("для печати страницы нужно свободное место для парковки вверху справа (X200 Y30)")
	}
	hash := sha256.Sum256([]byte(raw))
	phase := "preview"
	if print {
		phase = "print"
	}
	return d.start(phase, func(context.Context) (string, error) {
		return d.runPage(job, hash, print, speed)
	})
}

// runPage owns the serial connection until preview or the final return finishes.
func (d *Service) runPage(job *sheet.Job, hash [32]byte, print bool, speed string) (string, error) {
	p := d.panel
	if p == nil || !p.bound {
		return "", errors.New("отсчёт стола недоступен")
	}
	alreadyAtStart := d.checked == hash && !p.down
	d.checked = [32]byte{}
	if err := p.s.corners.checkJob(job); err != nil {
		return "", err
	}
	if err := p.departure(job.Clip); err != nil {
		return "", err
	}
	s := p.s
	if speed == "fast" {
		travel, writing, vertical := s.travelFeed, s.writeFeed, s.zFeed
		s.travelFeed, s.writeFeed, s.zFeed = 5000, 5000, 1200
		defer func() { s.travelFeed, s.writeFeed, s.zFeed = travel, writing, vertical }()
	}

	depth, err := d.pageDepth(job.Face, print)
	if err != nil {
		return "", err
	}
	if err := d.prepareMove(); err != nil {
		return "", err
	}

	d.publishPage(job, hash, print)
	p.job = *job
	if !print || !alreadyAtStart {
		message, err := d.approachStart(job.Strokes[0][0], print)
		if err != nil {
			return "", err
		}
		if !print {
			d.checked = hash
			return message, d.rememberPosition()
		}
	}
	return d.writeAndPark(job, depth)
}

func (d *Service) pageDepth(face string, print bool) (float64, error) {
	s := d.panel.s
	depth := 0.
	if d.name == simulatorName {
		depth, s.lift = 2, -1
	} else if s.contacts != nil {
		depth = s.contacts[face]
	} else if d.volatile {
		depth = s.trialDepth
	} else {
		base, err := penSettingFor(d.settingsPort)
		if err != nil {
			return 0, err
		}
		depth = s.loadPageCalibration(base, face, io.Discard)
	}
	if print && depth == 0 && s.lift != 0 {
		return 0, errors.New("укажите измеренное касание бумаги на этапе «Печать»")
	}
	if s.lift == 0 || (print && depth*s.lift >= 0) {
		return 0, errors.New("проверьте подъём ручки на этапе «Плоттер» и касание для выбранной стороны")
	}

	return depth, nil
}

func (d *Service) publishPage(job *sheet.Job, hash [32]byte, print bool) {
	p := d.panel
	s := p.s
	n, total := 1, 1
	if job.Page != nil {
		n, total = job.Page.Number, job.Page.Total
	}
	d.mu.Lock()
	d.state.Page, d.state.Pages, d.state.Face = n, total, job.Face
	d.state.SinglePage = job.Page != nil && job.Page.Single
	d.state.JobDigest = fmt.Sprintf("%x", hash)
	d.state.Sent, d.state.Strokes = 0, len(job.Strokes)
	if print {
		d.logLocked(fmt.Sprintf("Печать страницы %d из %d. Штрихов в очереди — %d.", n, total, len(job.Strokes)))
		d.logLocked(fmt.Sprintf("Скорость, мм/мин. Письмо %d, переезд %d, подъём и опускание %d.", s.writeFeed, s.travelFeed, s.zFeed))
	} else {
		d.logLocked(fmt.Sprintf("Страница %d. Границы листа, хода и зажима проверены.", n))
	}
	d.logLocked(fmt.Sprintf("Расчётное начало движения X%.2f Y%.2f. Контроллер WPos %.3f %.3f %.3f.", p.at.X, p.at.Y, s.current[0], s.current[1], s.current[2]))
	d.mu.Unlock()
}

func (d *Service) approachStart(first sheet.Point, print bool) (string, error) {
	p := d.panel
	s := p.s
	if print {
		park := p.origin.Target(sheet.DesktopPark, 0)
		if !near(s.current, park) {
			if err := s.travelTo(park); err != nil {
				return "", motionError(err)
			}
		}
		p.at, p.down = sheet.DesktopPark, false
		d.mu.Lock()
		d.logLocked("Исходная точка подтверждена: X200 Y30, ручка поднята.")
		d.mu.Unlock()
	}
	if err := p.moveRaised(first); err != nil {
		return "", motionError(err)
	}
	p.down = false
	p.at = first
	startMessage := fmt.Sprintf("Начало штриха X%.2f Y%.2f мм.", first.X, first.Y)

	if print {
		d.mu.Lock()
		d.logLocked(startMessage)
		d.mu.Unlock()
	}

	return startMessage, nil
}

func (d *Service) writeAndPark(job *sheet.Job, depth float64) (string, error) {
	p := d.panel
	s := p.s
	// Separate the last pen lift from the return. Each stream waits for
	// both planner synchronization and an Idle report at the target.
	park := motion.Origin{Grid: *job.Home, Work: p.origin.Target(*job.Home, 0)}
	err := d.streamPage(s.planner().WritingPath(job, park, depth))
	if err != nil {
		return "", motionError(err)
	}
	lastLine := job.Strokes[len(job.Strokes)-1]
	p.at, p.down = lastLine[len(lastLine)-1], false
	d.mu.Lock()
	d.state.PausePending = false
	d.state.Returning = true
	d.publishPosition()
	d.logLocked(fmt.Sprintf("Последний штрих X%.2f Y%.2f. Контроллер подтвердил подъём. Возврат в парковку.", p.at.X, p.at.Y))
	d.mu.Unlock()
	if err = s.travelTo(park.Work); err != nil {
		return "", motionError(fmt.Errorf("возврат в парковку не подтверждён: %w", err))
	}
	p.at, p.down = park.Grid, false
	return fmt.Sprintf("Печать завершена. Штрихов %d из %d. Ручка поднята, парковка X200 Y30 подтверждена контроллером.", len(job.Strokes), len(job.Strokes)), d.rememberPosition()
}
