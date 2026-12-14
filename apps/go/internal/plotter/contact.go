package plotter

import (
	"errors"
	"math"
	"slices"

	"plottery.local/agent/internal/sheet"
)

// A paper change only updates the contact distance. The physical lift direction
// comes from the previously tested setup of this pen holder.
func (d *Service) PaperContact(port, face string, distance *float64) (float64, error) {
	if d.Status().Busy {
		return 0, errors.New("дождитесь завершения команды плоттера")
	}
	d.wire.Lock()
	defer d.wire.Unlock()
	d.mu.Lock()
	busy := d.done != nil || d.closing
	d.mu.Unlock()
	if busy || d.panel == nil || port != d.name || d.panel.s.contacts == nil || !slices.Contains(sheet.PaperFaces, face) {
		return 0, errors.New("выберите подключённый USB-плоттер и текущую страницу")
	}
	s := d.panel.s

	if !d.liftReady || !d.panel.bound {
		return 0, errors.New("подтвердите положение и подъём")
	}
	if distance == nil {
		return math.Abs(s.contacts[face]), nil
	}
	if d.Status().Phase != "contact" || face != s.trialFace || *distance != math.Abs(s.trialDepth) || s.trialDepth == 0 {
		return 0, errors.New("проверьте кружок для этой стороны и высоты")
	}
	s.contacts[face] = s.trialDepth
	s.trialDepth = 0
	return *distance, nil
}
