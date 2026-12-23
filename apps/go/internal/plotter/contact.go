package plotter

import (
	"errors"
	"math"
	"slices"

	"plottery.local/agent/internal/sheet"
)

// Expose the full measured gap in Studio. Zero still means uncalibrated.
func (s *sheetSession) contactGap(depth float64) float64 {
	return math.Round(math.Abs(depth-s.lift)*1e6) / 1e6
}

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
		depth, ok := s.contacts[face]
		if !ok {
			return 0, nil
		}
		return s.contactGap(depth), nil
	}
	if d.Status().Phase != "contact" || face != s.trialFace || *distance != s.contactGap(s.trialDepth) || !s.trialReady {
		return 0, errors.New("проверьте кружок для этой стороны и высоты")
	}
	s.contacts[face] = s.trialDepth
	s.trialReady, s.trialDepth = false, 0
	return *distance, nil
}
