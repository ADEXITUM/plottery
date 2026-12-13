// Package motion builds and checks absolute paths without performing controller I/O.
package motion

import (
	"fmt"
	"math"
	"strconv"
	"strings"

	"plottery.local/agent/internal/grbl"
)

type Block struct {
	Line   string
	Target grbl.Position
	Stroke int // completed by this block, for reporting queue progress
}

type Path struct {
	Blocks []Block
	Last   grbl.Position
	feed   int
}

func (p *Path) Move(target grbl.Position, speed int) {
	var cmd strings.Builder
	if len(p.Blocks) == 0 {
		cmd.WriteString("G21 G90 G94 G1")
	} else {
		cmd.WriteString("G1")
	}
	for i := range target {
		target[i] = math.Round(target[i]*1000) / 1000
		if target[i] != p.Last[i] {
			cmd.WriteByte(' ')
			cmd.WriteByte("XYZ"[i])
			cmd.WriteString(strconv.FormatFloat(target[i], 'f', -1, 64))
		}
	}
	if target == p.Last {
		return
	}
	if speed != p.feed {
		fmt.Fprintf(&cmd, " F%d", speed)
	}
	cmd.WriteByte('\n')
	p.Blocks = append(p.Blocks, Block{Line: cmd.String(), Target: target})
	p.Last, p.feed = target, speed
}
