package main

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
}

var modelBed = func() bedGeometry {
	var b bedGeometry
	if err := json.Unmarshal(bedModelJSON, &b); err != nil {
		panic(err)
	}
	return b
}()
