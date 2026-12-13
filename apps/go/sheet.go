package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"slices"
)

type gridPoint struct{ X, Y float64 }

var paperFaces = []string{"", "lower", "upper", "upright-left", "upright-right"}

func (p *gridPoint) UnmarshalJSON(data []byte) error {
	var pair []*float64
	if err := json.Unmarshal(data, &pair); err != nil || len(pair) != 2 || pair[0] == nil || pair[1] == nil {
		return errors.New("у точки должны быть две числовые координаты в миллиметрах")
	}
	p.X, p.Y = *pair[0], *pair[1]
	return nil
}

type sheetClip struct {
	Edge  string  `json:"edge"`
	Depth float64 `json:"depth"`
}

type pageNumber struct {
	Number int    `json:"number"`
	Total  int    `json:"total"`
	Side   string `json:"side,omitempty"`
}

func (job *sheetFile) needsPageTurn() bool {
	if job.Page == nil || job.Page.Number >= job.Page.Total {
		return false
	}
	if job.Page.Side != "" {
		return job.Page.Side == "right"
	}
	return job.Face == "upper" || job.Face == "upright-right"
}

type sheetFile struct {
	Version      int           `json:"version"`
	Device       string        `json:"device"`
	Space        string        `json:"space"`
	Clip         sheetClip     `json:"clip"`
	InkTop       float64       `json:"inkTop,omitempty"`
	Paper        []gridPoint   `json:"paper,omitempty"` // opposite corners on the bed grid (v2)
	Home         *gridPoint    `json:"home,omitempty"`
	Face         string        `json:"face,omitempty"`
	Page         *pageNumber   `json:"page,omitempty"`
	UprightHatch bool          `json:"uprightHatch,omitempty"` // two ordered passes on a single upright notebook page
	Strokes      [][]gridPoint `json:"strokes"`
}

func (job *sheetFile) onPaper(p gridPoint) bool {
	if len(job.Paper) == 0 {
		return job.Version < 2
	}
	a, b := job.Paper[0], job.Paper[1]
	return p.X > a.X+tolerance && p.X < b.X-tolerance && p.Y > a.Y+tolerance && p.Y < b.Y-tolerance
}

func (c sheetClip) validate() error {
	switch c.Edge {
	case "left", "right", "top", "bottom":
		if c.Depth <= 0 || c.Depth > 100 {
			return errors.New("неверный выступ зажима")
		}
	case "none":
	default:
		return errors.New("неизвестный край зажима")
	}
	return nil
}

func (c sheetClip) allows(p gridPoint) bool {
	left, right, top, bottom := modelBed.TipLeft, float64(modelBed.GridWidth), modelBed.TipTop, float64(modelBed.GridHeight)
	switch c.Edge {
	case "left":
		left = math.Max(left, c.Depth)
	case "right":
		right -= c.Depth
	case "top":
		top = math.Max(top, c.Depth)
	case "bottom":
		bottom -= c.Depth
	}
	// All strokes and straight pen-up journeys stay inside this convex rectangle.
	return p.X > left+tolerance && p.X < right-tolerance && p.Y > top+tolerance && p.Y < bottom-tolerance
}

func loadSheet(path string) (*sheetFile, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return readSheet(f)
}

func readSheet(r io.Reader) (*sheetFile, error) {
	const maxBytes = 8 << 20
	data, err := io.ReadAll(io.LimitReader(r, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if len(data) > maxBytes {
		return nil, errors.New("файл задания превышает 8 МБ")
	}
	var job sheetFile
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err = decoder.Decode(&job); err != nil {
		return nil, err
	}
	if err = decoder.Decode(new(any)); err != io.EOF {
		return nil, errors.New("лишние данные в файле задания")
	}
	if err := job.validate(); err != nil {
		return nil, err
	}
	return &job, nil
}

func (job *sheetFile) validate() error {
	if (job.Version != 1 && job.Version != 2) || job.Space != "grid-mm-right-down" || job.Device != "BtWriter" {
		return errors.New("требуется задание Plottery v1 или v2 для этого плоттера")
	}
	if job.Version == 2 || job.Paper != nil {
		if len(job.Paper) != 2 || job.Paper[1].X <= job.Paper[0].X || job.Paper[1].Y <= job.Paper[0].Y {
			return errors.New("не заданы два противоположных угла листа по сетке")
		}
	}
	if err := job.Clip.validate(); err != nil {
		return err
	}
	if job.InkTop != 0 && (job.Version != 2 || job.InkTop < modelBed.TipTop || job.InkTop >= float64(modelBed.GridHeight)) {
		return errors.New("некорректная верхняя граница хода пера для листа")
	}
	inkTop := math.Max(job.InkTop, modelBed.TipTop)
	points := 0
	if job.Home != nil && (job.Version != 2 || !job.Clip.allows(*job.Home)) {
		return errors.New("парковка вне доступной зоны стола")
	}
	if job.Face != "" && (job.Version != 2 || !slices.Contains(paperFaces, job.Face)) {
		return errors.New("неизвестная сторона разворота")
	}
	if job.Page != nil && (job.Version != 2 || job.Page.Number < 1 || job.Page.Number > job.Page.Total) {
		return errors.New("некорректный номер страницы документа")
	}
	if job.Page != nil && !slices.Contains([]string{"", "left", "right"}, job.Page.Side) {
		return errors.New("неизвестная сторона страницы документа")
	}
	if len(job.Strokes) == 0 {
		return errors.New("в задании нет штрихов")
	}
	for i, line := range job.Strokes {
		points += len(line)
		if len(line) == 0 || points > 100000 {
			return errors.New("пустой штрих или более 100 000 точек")
		}
		for _, p := range line {
			if p.Y <= inkTop+tolerance {
				return fmt.Errorf("штрих %d на Y %.2f мм попал в верхнюю слепую зону до Y%g", i+1, p.Y, inkTop)
			}
			if !job.onPaper(p) {
				return fmt.Errorf("штрих %d: точка %.3f, %.3f мм выходит за край листа", i+1, p.X, p.Y)
			}
			if !job.Clip.allows(p) {
				return fmt.Errorf("штрих %d: точка %.3f, %.3f мм вне свободной зоны стола", i+1, p.X, p.Y)
			}
		}
	}
	return nil
}

type sheetOrigin struct {
	grid gridPoint
	work position // raised pen, current WPos, bound for this USB connection only
}

// Tip position at the manually measured upper-right stop of this BtWriter.
// This is an operator-selected reference, never a homing target.
var upperRightStop = gridPoint{X: modelBed.TipRight, Y: modelBed.TipTop}

// Parking inside the upper-right work area leaves clearance from both switches.
var desktopPark = gridPoint{X: 200, Y: 30}
var notebookPark = gridPoint{X: 30, Y: 30}
var notebookTop = gridPoint{X: 30, Y: modelBed.TipTop + 1}

func (job *sheetFile) inkBounds() (lo, hi gridPoint) {
	lo = job.Strokes[0][0]
	hi = lo
	for _, line := range job.Strokes {
		for _, p := range line {
			lo.X, lo.Y = math.Min(lo.X, p.X), math.Min(lo.Y, p.Y)
			hi.X, hi.Y = math.Max(hi.X, p.X), math.Max(hi.Y, p.Y)
		}
	}
	return lo, hi
}

func printSheetInfo(out io.Writer, job *sheetFile) {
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
	lo, hi := job.inkBounds()
	fmt.Fprintf(out, "Штрихов %d, точек %d. Границы чернил по сетке X %.2f…%.2f, Y %.2f…%.2f мм.\n", len(job.Strokes), points, lo.X, hi.X, lo.Y, hi.Y)
	if len(job.Paper) == 0 {
		fmt.Fprintln(out, "Старое задание без размеров бумаги. Проверены границы стола и зажима.")
	} else {
		fmt.Fprintf(out, "Проверен лист от X %.1f Y %.1f до X %.1f Y %.1f мм.\n", job.Paper[0].X, job.Paper[0].Y, job.Paper[1].X, job.Paper[1].Y)
	}
}

func (o sheetOrigin) target(p gridPoint, z float64) position {
	return position{o.work[0] + p.X - o.grid.X, o.work[1] + p.Y - o.grid.Y, o.work[2] + z}
}

// A clearance move consists of separate vertical and horizontal legs. Never
// descend while the pen is still crossing the paper. The signed extra lift is
// relative to the normal raised reference, independent of the contact depth.
func (s *sheetSession) travel(path *sheetPath, target position, force bool) {
	distance := math.Hypot(target[0]-path.last[0], target[1]-path.last[1])
	if distance < .001 {
		path.move(target, s.zFeed)
		return
	}
	z := target[2]
	if force || distance >= 20 {
		z += s.lift
	}
	path.move(position{path.last[0], path.last[1], z}, s.zFeed)
	path.move(position{target[0], target[1], z}, s.travelFeed)
	path.move(target, s.zFeed)
}

func (s *sheetSession) travelTo(target position) error {
	path := sheetPath{last: s.current}
	s.travel(&path, target, true)
	return s.stream(path, nil)
}

func (s *sheetSession) follow(job *sheetFile, origin sheetOrigin, depth float64, progress func(int)) error {
	if !job.Clip.allows(origin.grid) {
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
func (s *sheetSession) writingPath(job *sheetFile, origin sheetOrigin, depth float64) sheetPath {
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
