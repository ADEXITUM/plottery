package main

import (
	"encoding/json"
	"plottery.local/agent/internal/webserial"
	"syscall/js"
	"time"

	"plottery.local/agent/internal/plotter"
)

func post(m any) { js.Global().Call("postMessage", m) }
func main() {
	p := webserial.New()
	trial := plotter.NewSerialTrial(p)
	js.Global().Set("onmessage", js.FuncOf(func(_ js.Value, args []js.Value) any {
		m := args[0].Get("data")
		if !p.Receive(m) && m.Get("kind").String() == "action" {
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
