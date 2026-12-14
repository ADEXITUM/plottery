package plotter

func (d *Service) Close() {
	d.mu.Lock()
	d.closing = true
	d.mu.Unlock()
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
