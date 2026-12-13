package sheet

import (
	"math"
)

func SameOpenSpread(left, right *Job) bool {
	return left != nil && right != nil && left.Face == "lower" && right.Face == "upper" && left.Clip == right.Clip &&
		len(left.Paper) == 2 && len(right.Paper) == 2 && math.Abs(left.Paper[0].X-right.Paper[0].X) <= Tolerance &&
		math.Abs(left.Paper[1].X-right.Paper[1].X) <= Tolerance && math.Abs(left.Paper[0].Y-right.Paper[1].Y) <= Tolerance
}

func UprightHatchPair(left, right *Job) bool {
	return left.UprightHatch && right.UprightHatch && left.Face == "lower" && right.Face == "upper" &&
		len(left.Strokes) == 2 && len(right.Strokes) == 2 && left.Clip == right.Clip &&
		len(left.Paper) == 2 && len(right.Paper) == 2 && left.Paper[0] == right.Paper[0] && left.Paper[1].Y == right.Paper[1].Y &&
		left.Home != nil && right.Home != nil && *left.Home == *right.Home && left.Home.Y < left.Paper[0].Y
}
