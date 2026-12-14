package plotter

// RequestClose prevents new operations before asking the operator for confirmation.
// It returns false when the caller must keep the window open.
func (d *Service) RequestClose(confirm func() bool, warn func(string)) bool {
	d.mu.Lock()
	if d.closing {
		d.mu.Unlock()
		return false
	}
	d.closing = true
	needsConfirmation := d.done != nil || d.state.Down
	d.mu.Unlock()
	if !needsConfirmation {
		return true
	}
	if !confirm() {
		d.mu.Lock()
		d.closing = false
		d.mu.Unlock()
		return false
	}
	if done := d.stop(); done != nil {
		<-done
		if s := d.Status(); s.Phase == "error" {
			warn(s.Message)
		}
	}
	return true
}

func (d *Service) Close() {
	if done := d.stop(); done != nil {
		<-done
	}
	d.mu.Lock()
	d.silenceLocked()
	d.mu.Unlock()
	d.wire.Lock()
	defer d.wire.Unlock()
	d.release()
}
