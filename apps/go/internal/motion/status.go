package motion

import (
	"fmt"
	"math"

	"plottery.local/agent/internal/grbl"
	"plottery.local/agent/internal/sheet"
)

// Check only segments that have already been sent, in traversal order.
// A status report can skip any number of short segments, including a lift.
func CheckStatus(st grbl.Status, start grbl.Position, sent []Block, first int) (int, error) {
	if st.Frame != "WPos" || st.State != "Idle" && st.State != "Run" {
		return first, fmt.Errorf("движение прервано: %s %s", st.State, st.Frame)
	}
	if first > 0 {
		start = sent[first-1].Target
	}
	for i := first; i < len(sent); i++ {
		end := sent[i].Target
		if onSheetSegment(st.Pos, start, end) {
			return i, nil
		}
		start = end
	}
	return first, fmt.Errorf("WPos %v вне переданной траектории", st.Pos)
}

func onSheetSegment(pos, start, end grbl.Position) bool {
	minT, maxT := 0., 1.
	for axis, v := range pos {
		// The same fraction of the move must fit all three axis readings.
		delta := end[axis] - start[axis]
		if delta == 0 {
			if math.Abs(v-start[axis]) > sheet.Tolerance {
				return false
			}
			continue
		}
		t := (v - start[axis]) / delta
		dt := sheet.Tolerance / math.Abs(delta)
		minT = math.Max(minT, t-dt)
		maxT = math.Min(maxT, t+dt)
	}
	return minT <= maxT
}
