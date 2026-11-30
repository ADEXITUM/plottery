package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
)

type gridPoint struct{ X, Y float64 }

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

type sheetFile struct {
	Version int           `json:"version"`
	Device  string        `json:"device"`
	Space   string        `json:"space"`
	Clip    sheetClip     `json:"clip"`
	Strokes [][]gridPoint `json:"strokes"`
}

func (c sheetClip) allows(p gridPoint) bool {
	left, right, top, bottom := float64(standWidth), 210., 0., 300.
	switch c.Edge {
	case "left":
		left = math.Max(left, c.Depth)
	case "right":
		right -= c.Depth
	case "top":
		top += c.Depth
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
	const maxBytes = 8 << 20
	data, err := io.ReadAll(io.LimitReader(f, maxBytes+1))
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
	if job.Version != 1 || job.Space != "grid-mm-right-down" || job.Device != "BtWriter" {
		return nil, errors.New("требуется задание Plottery v1 для сетки BtWriter")
	}
	switch job.Clip.Edge {
	case "left", "right", "top", "bottom":
		if job.Clip.Depth <= 0 || job.Clip.Depth > 100 {
			return nil, errors.New("неверный выступ зажима")
		}
	case "none":
	default:
		return nil, errors.New("неизвестный край зажима")
	}
	points := 0
	if len(job.Strokes) == 0 {
		return nil, errors.New("в задании нет штрихов")
	}
	for i, line := range job.Strokes {
		points += len(line)
		if len(line) == 0 || points > 100000 {
			return nil, errors.New("пустой штрих или более 100 000 точек")
		}
		for _, p := range line {
			if !job.Clip.allows(p) {
				return nil, fmt.Errorf("штрих %d: точка %.3f, %.3f мм вне свободной зоны стола", i+1, p.X, p.Y)
			}
		}
	}
	return &job, nil
}

type sheetOrigin struct {
	grid gridPoint
	work position // raised pen, current WPos, bound for this USB connection only
}

// Tip position at the manually measured upper-right stop of this BtWriter.
// This is an operator-selected reference, never a homing target.
var upperRightStop = gridPoint{X: 216, Y: 22}

func (job *sheetFile) checkRightApproach() error {
	// Once the raised pen enters from the right, the rest of the straight
	// approach lies in the same convex free rectangle as the first stroke.
	if job.Clip.Edge == "right" || !job.Clip.allows(gridPoint{X: 209, Y: upperRightStop.Y}) {
		return errors.New("зажим перекрывает вход с правого упора")
	}
	for _, line := range job.Strokes {
		for _, p := range line {
			if p.Y <= upperRightStop.Y+tolerance {
				return fmt.Errorf("штрих на Y %.2f мм достигает верхнего упора. Сдвиньте задание ниже Y %.0f мм", p.Y, upperRightStop.Y)
			}
		}
	}
	return nil
}

func (o sheetOrigin) target(p gridPoint, z float64) position {
	return position{o.work[0] + p.X - o.grid.X, o.work[1] + p.Y - o.grid.Y, o.work[2] + z}
}

// Depth zero rehearses the full page with the pen raised; no Z movement.
func (s *sheetSession) follow(job *sheetFile, origin sheetOrigin, depth float64, progress func(int)) error {
	if !job.Clip.allows(origin.grid) {
		return errors.New("точка привязки вне свободной части сетки")
	}
	strokeFeed := s.writeFeed
	if depth == 0 {
		strokeFeed = s.travelFeed
	}
	for i, line := range job.Strokes {
		if err := s.move(origin.target(line[0], 0), s.travelFeed); err != nil {
			return err
		}
		if depth != 0 {
			if err := s.move(origin.target(line[0], depth), feed); err != nil {
				return err
			}
		}
		if err := s.stroke(line[1:], origin, depth, strokeFeed); err != nil {
			return err
		}
		if depth != 0 {
			if err := s.move(origin.target(line[len(line)-1], 0), feed); err != nil {
				return err
			}
		}
		progress(i + 1)
	}
	return s.move(origin.work, s.travelFeed)
}
