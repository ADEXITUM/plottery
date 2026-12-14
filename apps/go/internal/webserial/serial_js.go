package webserial

import (
	"errors"
	"syscall/js"
	"time"
)

// One writer and one pending browser write. GRBL replies still travel through
// the byte reader. A successful stream write is not a device acknowledgement.
type Port struct {
	in      chan []byte
	sent    chan bool
	failed  chan struct{}
	pending []byte
}

func (p *Port) Close() error {
	select {
	case <-p.failed:
	default:
		close(p.failed)
	}
	return nil
}

var disconnected = errors.New("нет подтверждения передачи через Web Serial")

func (p *Port) Read(dst []byte) (int, error) {
	select {
	case <-p.failed:
		return 0, disconnected
	default:
	}
	if len(p.pending) == 0 {
		select {
		case <-p.failed:
			return 0, disconnected
		case p.pending = <-p.in:
		case <-time.After(100 * time.Millisecond):
			return 0, nil
		}
	}
	n := copy(dst, p.pending)
	p.pending = p.pending[n:]
	return n, nil
}
func (p *Port) Write(b []byte) (int, error) {
	select {
	case <-p.failed:
		return 0, disconnected
	default:
	}
	post(map[string]any{"write": string(b)})
	select {
	case ok := <-p.sent:
		if ok {
			return len(b), nil
		}
	case <-time.After(2 * time.Second):
	case <-p.failed:
	}
	p.Close()
	return 0, disconnected
}
func post(m any) { js.Global().Call("postMessage", m) }

func New() *Port {
	return &Port{in: make(chan []byte, 64), sent: make(chan bool, 1), failed: make(chan struct{})}
}
func (p *Port) Receive(m js.Value) bool {
	switch m.Get("kind").String() {
	case "bytes":
		data := m.Get("bytes")
		n := data.Get("byteLength").Int()
		if n == 0 {
			return true
		}
		if n > 8192 {
			p.Close()
			return true
		}
		b := make([]byte, n)
		js.CopyBytesToGo(b, data)
		select {
		case p.in <- b:
		default:
			p.Close()
		}
	case "sent":
		select {
		case p.sent <- m.Get("ok").Bool():
		default:
			p.Close()
		}
	default:
		return false
	}
	return true
}
