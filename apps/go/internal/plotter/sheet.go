package plotter

import (
	"plottery.local/agent/internal/grbl"

	"plottery.local/agent/internal/sheet"

	"errors"
	"fmt"
	"io"
	"math"
)

type sheetOrigin struct {
	grid sheet.Point
	work grbl.Position // raised pen, current WPos, bound for this USB connection only
}

func PrintSheetInfo(out io.Writer, job *sheet.Job) {
	if job.Page != nil {
		fmt.Fprintf(out, "Страница документа %d из %d.\n", job.Page.Number, job.Page.Total)
	}
	switch job.Face {
	case "upper":
		fmt.Fprintln(out, "Положение на столе — верхняя половина разворота.")
	case "lower":
		fmt.Fprintln(out, "Положение на столе — нижняя половина разворота.")
	case "upright-left":
		fmt.Fprintln(out, "На столе левая страница тетради А4, верхом к надписям.")
	case "upright-right":
		fmt.Fprintln(out, "На столе правая страница тетради А4, верхом к надписям.")
	}
	points := 0
	for _, stroke := range job.Strokes {
		points += len(stroke)
	}
	lo, hi := job.InkBounds()
	fmt.Fprintf(out, "Штрихов %d, точек %d. Границы чернил по сетке X %.2f…%.2f, Y %.2f…%.2f мм.\n", len(job.Strokes), points, lo.X, hi.X, lo.Y, hi.Y)
	if len(job.Paper) == 0 {
		fmt.Fprintln(out, "Старое задание без размеров бумаги. Проверены границы стола и зажима.")
	} else {
		fmt.Fprintf(out, "Проверен лист от X %.1f Y %.1f до X %.1f Y %.1f мм.\n", job.Paper[0].X, job.Paper[0].Y, job.Paper[1].X, job.Paper[1].Y)
	}
}

func (o sheetOrigin) target(p sheet.Point, z float64) grbl.Position {
	return grbl.Position{o.work[0] + p.X - o.grid.X, o.work[1] + p.Y - o.grid.Y, o.work[2] + z}
}

// A clearance move consists of separate vertical and horizontal legs. Never
// descend while the pen is still crossing the paper. The signed extra lift is
// relative to the normal raised reference, independent of the contact depth.
func (s *sheetSession) travel(path *sheetPath, target grbl.Position, force bool) {
	distance := math.Hypot(target[0]-path.last[0], target[1]-path.last[1])
	if distance < .001 {
		path.move(target, s.zFeed)
		return
	}
	z := target[2]
	if force || distance >= 20 {
		z += s.lift
	}
	path.move(grbl.Position{path.last[0], path.last[1], z}, s.zFeed)
	path.move(grbl.Position{target[0], target[1], z}, s.travelFeed)
	path.move(target, s.zFeed)
}

func (s *sheetSession) travelTo(target grbl.Position) error {
	path := sheetPath{last: s.current}
	s.travel(&path, target, true)
	return s.stream(path, nil)
}

func (s *sheetSession) follow(job *sheet.Job, origin sheetOrigin, depth float64, progress func(int)) error {
	if !job.Clip.Allows(origin.grid) {
		return errors.New("точка привязки вне свободной части сетки")
	}
	path := sheetPath{last: s.current}
	if depth == 0 {
		// For a frame or dry run stay at clearance through every corner.
		path.move(origin.target(origin.grid, s.lift), s.zFeed)
		for i, line := range job.Strokes {
			for _, p := range line {
				path.move(origin.target(p, s.lift), s.travelFeed)
			}
			if len(path.blocks) > 0 {
				path.blocks[len(path.blocks)-1].stroke = i + 1
			}
		}
		path.move(origin.target(origin.grid, s.lift), s.travelFeed)
		path.move(origin.work, s.zFeed)
		return s.stream(path, progress)
	}
	path = s.writingPath(job, origin, depth)
	s.travel(&path, origin.work, true)
	return s.stream(path, progress)
}

// End at normal raised height above the last written point.
func (s *sheetSession) writingPath(job *sheet.Job, origin sheetOrigin, depth float64) sheetPath {
	path := sheetPath{last: s.current}
	for i, line := range job.Strokes {
		s.travel(&path, origin.target(line[0], 0), i == 0 && job.Home != nil)
		path.move(origin.target(line[0], depth), s.zFeed)
		for _, point := range line[1:] {
			path.move(origin.target(point, depth), s.writeFeed)
		}
		path.move(origin.target(line[len(line)-1], 0), s.zFeed)
		if len(path.blocks) > 0 {
			path.blocks[len(path.blocks)-1].stroke = i + 1
		}
	}
	return path
}
