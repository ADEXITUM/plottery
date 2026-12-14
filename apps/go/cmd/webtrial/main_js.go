package main

import (
	"encoding/json"
	"errors"
	"syscall/js"
	"time"

	"plottery.local/agent/internal/plotter"
)

// One writer and one pending browser write. GRBL replies still travel through
// the byte reader. A successful stream write is not a device acknowledgement.
type serial struct {
	in      chan []byte
	sent    chan bool
	failed  chan struct{}
	pending []byte
}

func (p *serial) Close() error {
	select {
	case <-p.failed:
	default:
		close(p.failed)
	}
	return nil
}

var disconnected = errors.New("нет подтверждения передачи через Web Serial")

func (p *serial) Read(dst []byte) (int, error) {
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
func (p *serial) Write(b []byte) (int, error) {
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
func main() {
	p := &serial{in: make(chan []byte, 64), sent: make(chan bool, 1), failed: make(chan struct{})}
	trial := plotter.NewSerialTrial(p)
	js.Global().Set("onmessage", js.FuncOf(func(_ js.Value, args []js.Value) any {
		m := args[0].Get("data")
		switch m.Get("kind").String() {
		case "bytes":
			data := m.Get("bytes")
			n := data.Get("byteLength").Int()
			if n == 0 {
				return nil
			}
			if n > 8192 {
				p.Close()
				return nil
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
		case "action":
			if err := trial.Run(m.Get("action").String(), m.Get("value").Float()); err != nil {
				post(map[string]any{"error": err.Error()})
			}
		}
		return nil
	}))
	post(map[string]any{"ready": true})
	var last plotter.Status
	for range time.Tick(40 * time.Millisecond) {
		s := trial.Status()
		if s != last {
			last = s
			data, _ := json.Marshal(s)
			post(map[string]any{"state": string(data)})
		}
	}
}
