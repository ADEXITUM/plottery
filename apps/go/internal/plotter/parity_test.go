package plotter

import (
	"crypto/sha256"
	"fmt"
	"io"
	"strings"
	"testing"
)

type movementLog struct {
	io.ReadWriteCloser
	lines []string
}

func (p *movementLog) Write(b []byte) (int, error) {
	if len(b) > 0 && b[0] == 'G' {
		p.lines = append(p.lines, strings.TrimSpace(string(b)))
	}
	return p.ReadWriteCloser.Write(b)
}

func TestMotionParity(t *testing.T) {
	p := &movementLog{}
	d := &Service{open: func(port string) (io.ReadWriteCloser, error) {
		var err error
		p.ReadWriteCloser, err = simulatorPort(port)
		return p, err
	}}
	bindSim(t, d)
	defer d.Close()
	raw := " " + trialPage + "\n"
	digest := fmt.Sprintf("%x", sha256.Sum256([]byte(raw)))
	if s := settle(t, d, d.CheckStart(raw)); !s.Checked || s.JobDigest != digest {
		t.Fatal(s)
	}
	s := settle(t, d, d.PrintPage(raw, "fast"))
	if s.JobDigest != digest || s.Phase != "print" || s.Sent != 3 || s.Down || s.X != 200 || s.Y != 30 || len(p.lines) < 20 {
		t.Fatal(s)
	}
	t.Logf("motion-parity %s %q", digest, p.lines)
}
