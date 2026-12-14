package plotter

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"os"
	"os/signal"

	"plottery.local/agent/internal/grbl"
)

func RunManual(portName string, input io.Reader, output io.Writer) error {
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
	p := manualPanel{s: s}
	s.corners, _, err = loadCorners(portName)
	if err != nil {
		return err
	}
	defer func() {
		if p.bound && p.down && s.checkPosition() == nil {
			_ = p.raise()
		}
	}()
	scan := bufio.NewScanner(input)
	enc := json.NewEncoder(output)
	for scan.Scan() {
		var r manualRequest
		e := json.Unmarshal(scan.Bytes(), &r)
		if e == nil {
			e = p.action(r)
		}
		result := manualReply{OK: e == nil, X: p.at.X, Y: p.at.Y, Down: p.down, Closed: !p.bound || r.Action == "close"}
		if e != nil {
			result.Error = e.Error()
		}
		if e = enc.Encode(result); e != nil {
			return e
		}
		if r.Action == "close" || !p.bound {
			return nil
		}
	}
	if err = scan.Err(); err != nil && err != io.EOF {
		return err
	}
	return nil
}
