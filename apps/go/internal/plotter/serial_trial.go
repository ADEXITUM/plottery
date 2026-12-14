package plotter

import (
	"errors"
	"io"
)

// SerialTrial accepts one already opened port. It never reads or writes the
// desktop profile. Only these fixed shapes are exposed to the browser.
type SerialTrial struct{ service *Service }

const trialCircle = `{"center":[95,100],"paper":[[0,0],[210,297]],"clip":{"edge":"none","depth":0},"inkTop":24.5}`
const trialPage = `{"version":2,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"none","depth":0},"inkTop":24.5,"home":[200,30],"paper":[[0,0],[210,297]],"strokes":[[[103,96],[101,96],[99.6,96.6],[99,98],[99,102],[99.6,103.4],[101,104],[103,104],[104.4,103.4],[105,102],[105,98],[104.4,96.6],[103,96]],[[108,96],[108,104]],[[114,96],[108,100],[114,104]]]}`

func NewSerialTrial(port io.ReadWriteCloser) *SerialTrial {
	return &SerialTrial{service: &Service{volatile: true, open: func(string) (io.ReadWriteCloser, error) { return port, nil }}}
}
func (t *SerialTrial) Status() Status { return t.service.Status() }
func (t *SerialTrial) Close()         { t.service.Close() }

// Call only from the single command dispatcher. Stop may interrupt motion.
// No pairing, Z sign or contact is inherited from earlier runs.
func (t *SerialTrial) Run(action string, value float64) error {
	d := t.service
	if action == "stop" {
		d.StopMotion()
		return nil
	}
	s := d.Status()
	if s.Busy {
		return errors.New("дождитесь завершения движения")
	}
	switch action {
	case "connect":
		if s.Run == 0 {
			return d.Connect("Web Serial", "")
		}
	case "bind":
		if s.Phase == "connect" && s.Port != "" {
			return d.Manual(`{"action":"bind","corner":"TR"}`)
		}
	case "lift":
		if s.Bound && (s.Phase == "manual" || s.Phase == "lift") {
			return d.ProbePenLift(value)
		}
	case "confirm":
		if s.Phase == "lift" && s.LiftTrial != 0 {
			return d.SavePenLift(s.LiftTrial)
		}
	case "circle":
		if s.LiftReady && (s.Phase == "setup" || s.Phase == "contact") {
			return d.ProbePaperContact(trialCircle, value)
		}
	case "print":
		if s.Phase == "contact" && s.Bound && !s.Down && s.LiftReady {
			return d.PrintPage(trialPage, "standard")
		}
	}
	return errors.New("этап пробы не подтверждён")
}
