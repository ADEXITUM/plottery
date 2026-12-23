package plotter

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/signal"

	"plottery.local/agent/internal/grbl"
	"strings"
	"time"

	"plottery.local/agent/internal/sheet"
)

// Queue is a validated list of operator-driven console jobs.
type Queue struct {
	Jobs                      []*sheet.Job
	Travel, Writing, Vertical int
	Scenario                  bool
	Gap                       bool
	Source                    string
}

func (q Queue) applyFeeds(s *sheetSession) {
	if q.Travel != 0 {
		s.travelFeed, s.writeFeed, s.zFeed = q.Travel, q.Writing, q.Vertical
	} else if !q.Gap {
		s.useFastFeeds()
	}
}

func (q Queue) Run(portName string) error {
	jobs := q.Jobs
	ctx, done := signal.NotifyContext(context.Background(), os.Interrupt)
	defer done()
	port, err := grbl.Open(portName)
	if err != nil {
		return err
	}
	defer port.Close()
	s, err := bindSheet(ctx, port)
	if err != nil {
		return err
	}
	q.applyFeeds(s)
	s.scenario = q.Scenario
	s.corners, _, err = loadCorners(portName)
	if err != nil {
		return err
	}
	s.penSetting, err = penSettingFor(portName)
	if err == nil {
		s.liftSetting = penSetting(strings.TrimSuffix(string(s.penSetting), ".depth-mm") + ".lift-mm")
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "Сохранение хода ручки недоступно в этом сеансе: %v\n", err)
	}
	if q.Gap {
		if err != nil {
			return err
		}
		log, e := os.CreateTemp(".", "gap-*.txt")
		if e != nil {
			return e
		}
		defer log.Close()
		fmt.Println("Журнал опыта:", log.Name())
		out := io.MultiWriter(os.Stdout, log)
		fmt.Fprintln(out, time.Now().Format(time.RFC3339), portName, q.Source)
		depth := s.loadPageCalibration(s.penSetting, jobs[0].Face, out)
		if depth*s.lift >= 0 {
			return errors.New("для этой стороны требуется ранее проверенный дополнительный подъём")
		}
		e = gapConsole(s, jobs[0], os.Stdin, out)
		if e != nil {
			fmt.Fprintln(log, e)
		}
		return e
	}
	return sheetConsole(s, jobs[0], os.Stdin, os.Stdout, jobs[1:]...)
}
