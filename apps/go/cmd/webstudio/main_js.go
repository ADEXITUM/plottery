// The worker exposes page operations only. It never parses or re-encodes a job.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"plottery.local/agent/internal/webserial"
	"syscall/js"
	"time"

	"plottery.local/agent/internal/plotter"
	"plottery.local/agent/internal/sheet"
)

func post(m map[string]any) { js.Global().Call("postMessage", m) }

func dispatch(d *plotter.Service, m js.Value) (any, error) {
	a := m.Get("args")
	switch m.Get("method").String() {
	case "Connect":
		if a.Index(0).String() == "Web Serial" {
			return nil, d.ConnectUSB(a.Index(1).Float(), a.Index(2).Float())
		}
		if a.Index(0).String() != "SIM" {
			return nil, errors.New("неизвестное подключение")
		}
		return nil, d.ConnectSimulator()
	case "ProbePenLift":
		return nil, d.ProbePenLift(a.Index(0).Float())
	case "SavePenLift":
		return nil, d.SavePenLift(a.Index(0).Float())
	case "FitPen":
		return nil, d.FitPen(a.Index(0).String(), a.Index(1).String())
	case "ProbePaperContact":
		return nil, d.ProbePaperContact(a.Index(0).String(), a.Index(1).Float())
	case "PreparePaperContact":
		return nil, d.PreparePaperContact(a.Index(0).String())
	case "PaperContact":
		return d.PaperContact(a.Index(0).String(), a.Index(1).String(), nil)
	case "SavePaperContact":
		n := a.Index(2).Float()
		_, err := d.PaperContact(a.Index(0).String(), a.Index(1).String(), &n)
		return nil, err
	case "Manual":
		return nil, d.Manual(a.Index(0).String())
	case "ApproachMark":
		return nil, d.ApproachMark(sheet.Clip{Edge: a.Index(0).String(), Depth: a.Index(1).Float()})
	case "Park":
		return nil, d.Park(sheet.Clip{Edge: a.Index(0).String(), Depth: a.Index(1).Float()})
	case "CheckStart":
		return nil, d.CheckStart(a.Index(0).String())
	case "PrintSpread":
		return nil, d.PrintSpread(a.Index(0).String(), a.Index(1).String(), a.Index(2).String(), func(s plotter.Status) { sendStatus(s, nil) })
	case "PrintPageAtSpeed":
		return nil, d.PrintPage(a.Index(0).String(), a.Index(1).String())
	case "SetPaused":
		return nil, d.SetPaused(uint64(a.Index(0).Int()), a.Index(1).Bool())
	case "AcknowledgePage":
		d.AcknowledgePage(uint64(a.Index(0).Int()))
	case "Stop":
		d.StopMotion()
	case "Status":
	default:
		return nil, errors.New("неизвестная команда студии")
	}
	return nil, nil
}

func sendStatus(s plotter.Status, reply map[string]any) {
	if reply == nil {
		reply = map[string]any{}
	}
	data, _ := json.Marshal(s)
	reply["state"] = string(data)
	post(reply)
}

func main() {
	port := webserial.New()
	d := plotter.NewBrowserService(port, func() { post(map[string]any{"bell": true}) })
	go d.Monitor(context.Background())
	var last plotter.Status
	publish := func(reply map[string]any) {
		s := d.Status()
		if s == last && reply == nil {
			return
		}
		last = s
		sendStatus(s, reply)
	}
	js.Global().Set("onmessage", js.FuncOf(func(_ js.Value, args []js.Value) any {
		m := args[0].Get("data")
		if port.Receive(m) {
			return nil
		}
		go func() {
			result, err := dispatch(d, m)
			reply := map[string]any{"id": m.Get("id").Int(), "value": result}
			if err != nil {
				reply["error"] = err.Error()
			}
			publish(reply)
		}()
		return nil
	}))
	post(map[string]any{"ready": true})
	for range time.Tick(40 * time.Millisecond) {
		publish(nil)
	}
}
