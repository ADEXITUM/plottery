// Package sheet defines the physical page format and its geometric limits in millimetres.
package sheet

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

type Point struct{ X, Y float64 }

var PaperFaces = []string{"", "lower", "upper", "upright-left", "upright-right"}

func (p *Point) UnmarshalJSON(data []byte) error {
	var pair []*float64
	if err := json.Unmarshal(data, &pair); err != nil || len(pair) != 2 || pair[0] == nil || pair[1] == nil {
		return errors.New("у точки должны быть две числовые координаты в миллиметрах")
	}
	p.X, p.Y = *pair[0], *pair[1]
	return nil
}

type Clip struct {
	Edge  string  `json:"edge"`
	Depth float64 `json:"depth"`
}

type Page struct {
	Number int    `json:"number"`
	Total  int    `json:"total"`
	End    int    `json:"end,omitempty"` // Inclusive selected range boundary, zero for the full document.
	Side   string `json:"side,omitempty"`
	Single bool   `json:"single,omitempty"` // Print just this page, preserving its document number.
}

func (job *Job) NeedsPageTurn() bool {
	if job.Page == nil || job.Page.Single || job.Page.Number >= job.Page.Total || (job.Page.End != 0 && job.Page.Number >= job.Page.End) {
		return false
	}
	if job.Page.Side != "" {
		return job.Page.Side == "right"
	}
	return job.Face == "upper" || job.Face == "upright-right"
}

type Job struct {
	Version      int       `json:"version"`
	Device       string    `json:"device"`
	Space        string    `json:"space"`
	Clip         Clip      `json:"clip"`
	InkTop       float64   `json:"inkTop,omitempty"`
	Paper        []Point   `json:"paper,omitempty"` // opposite corners on the bed grid (v2)
	Home         *Point    `json:"home,omitempty"`
	Face         string    `json:"face,omitempty"`
	Page         *Page     `json:"page,omitempty"`
	UprightHatch bool      `json:"uprightHatch,omitempty"` // two ordered passes on a single upright notebook page
	Strokes      [][]Point `json:"strokes"`
}

func (job *Job) OnPaper(p Point) bool {
	if len(job.Paper) == 0 {
		return job.Version < 2
	}
	a, b := job.Paper[0], job.Paper[1]
	return p.X > a.X+Tolerance && p.X < b.X-Tolerance && p.Y > a.Y+Tolerance && p.Y < b.Y-Tolerance
}

func (c Clip) Validate() error {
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

func (c Clip) Allows(p Point) bool {
	left, right, top, bottom := Bed.TipLeft, float64(Bed.GridWidth), Bed.TipTop, float64(Bed.GridHeight)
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
	return p.X > left+Tolerance && p.X < right-Tolerance && p.Y > top+Tolerance && p.Y < bottom-Tolerance
}

func Load(path string) (*Job, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return Read(f)
}

func Read(r io.Reader) (*Job, error) {
	const maxBytes = 8 << 20
	data, err := io.ReadAll(io.LimitReader(r, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if len(data) > maxBytes {
		return nil, errors.New("файл задания превышает 8 МБ")
	}
	var job Job
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err = decoder.Decode(&job); err != nil {
		return nil, err
	}
	if err = decoder.Decode(new(any)); err != io.EOF {
		return nil, errors.New("лишние данные в файле задания")
	}
	if err := job.Validate(); err != nil {
		return nil, err
	}
	return &job, nil
}

func (job *Job) Validate() error {
	if (job.Version != 1 && job.Version != 2) || job.Space != "grid-mm-right-down" || job.Device != "BtWriter" {
		return errors.New("требуется задание Plottery v1 или v2 для этого плоттера")
	}
	if job.Version == 2 || job.Paper != nil {
		if len(job.Paper) != 2 || job.Paper[1].X <= job.Paper[0].X || job.Paper[1].Y <= job.Paper[0].Y {
			return errors.New("не заданы два противоположных угла листа по сетке")
		}
	}
	if err := job.Clip.Validate(); err != nil {
		return err
	}
	if job.InkTop != 0 && (job.Version != 2 || job.InkTop < Bed.TipTop || job.InkTop >= float64(Bed.GridHeight)) {
		return errors.New("некорректная верхняя граница хода пера для листа")
	}
	inkTop := math.Max(job.InkTop, Bed.TipTop)
	points := 0
	if job.Home != nil && (job.Version != 2 || !job.Clip.Allows(*job.Home)) {
		return errors.New("парковка вне доступной зоны стола")
	}
	if job.Face != "" && (job.Version != 2 || !slices.Contains(PaperFaces, job.Face)) {
		return errors.New("неизвестная сторона разворота")
	}
	if job.Page != nil && (job.Version != 2 || job.Page.Number < 1 || job.Page.Number > job.Page.Total ||
		(job.Page.End != 0 && (job.Page.End < job.Page.Number || job.Page.End > job.Page.Total))) {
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
			if p.Y <= inkTop+Tolerance {
				return fmt.Errorf("штрих %d на Y %.2f мм попал в верхнюю слепую зону до Y%g", i+1, p.Y, inkTop)
			}
			if !job.OnPaper(p) {
				return fmt.Errorf("штрих %d: точка %.3f, %.3f мм выходит за край листа", i+1, p.X, p.Y)
			}
			if !job.Clip.Allows(p) {
				return fmt.Errorf("штрих %d: точка %.3f, %.3f мм вне свободной зоны стола", i+1, p.X, p.Y)
			}
		}
	}
	return nil
}

func (job *Job) InkBounds() (lo, hi Point) {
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
