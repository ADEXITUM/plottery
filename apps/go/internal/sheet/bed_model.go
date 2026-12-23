package sheet

import (
	_ "embed"
	"encoding/json"
)

// Measurements of the installed pen tip relative to the printed grid, in mm.
// The Vue preview imports the same profile. Ink stays inside the printed grid.
//
//go:embed bed-model.json
var bedModelJSON []byte

type bedGeometry struct {
	GridWidth, GridHeight, GridPitch     int
	TipLeft, TipTop, TipRight, TipBottom float64
	MarkTravelDown                       float64 // measured inward leg, independent of the conservative ink boundary
}

var Bed = func() bedGeometry {
	var b bedGeometry
	if err := json.Unmarshal(bedModelJSON, &b); err != nil {
		panic(err)
	}
	return b
}()

const Tolerance = 0.08 // mm; status rounding and XY step resolution

// Tip position at the manually measured upper-right stop of this BtWriter.
// This is an operator-selected reference, never a homing target.
var UpperRightStop = Point{X: Bed.TipRight, Y: Bed.TipTop}

// Parking inside the upper-right work area leaves clearance from both switches.
var PagePark = Point{X: 200, Y: 30}
var NotebookPark = Point{X: 30, Y: 30}
var NotebookTop = Point{X: 30, Y: Bed.TipTop + 1}
