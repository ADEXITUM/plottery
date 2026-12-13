package main

import (
	"plottery.local/agent/internal/grbl"

	"plottery.local/agent/internal/sheet"

	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
)

// The installed tip's upper-right stop is the measured reference. Only
// measured full-axis travel can establish the opposite limits.
type cornerProfile struct {
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

func (c cornerProfile) valid() bool {
	return c.Width > 0 && c.Height > 0 && !math.IsInf(c.Width, 0) && !math.IsInf(c.Height, 0)
}

func loadCorners(port string) (cornerProfile, string, error) {
	if comName.MatchString(strings.ToUpper(port)) {
		port = strings.ToUpper(port)
	}
	base, err := penSettingFor(port)
	if err != nil {
		return cornerProfile{}, "", err
	}
	path := strings.TrimSuffix(string(base), ".depth-mm") + ".travel.json"
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return cornerProfile{}, path, nil
	}
	if err != nil {
		return cornerProfile{}, path, err
	}
	var c cornerProfile
	if json.Unmarshal(data, &c) != nil || !c.valid() {
		return c, path, errors.New("проверьте сохранённые размеры хода плоттера")
	}
	return c, path, nil
}

func cornersCommand(args []string) error {
	flags := flag.NewFlagSet("corners", flag.ContinueOnError)
	port := flags.String("port", "COM3", "порт плоттера")
	travel := flags.String("travel", "", "измеренный полный ход X,Y в мм")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return errors.New("corners [-port COM3] [-travel X,Y]")
	}
	c, path, err := loadCorners(*port)
	if *travel != "" && path != "" {
		v, e := grbl.Numbers(*travel, 2)
		if e != nil {
			return e
		}
		c = cornerProfile{v[0], v[1]}
		if !c.valid() {
			return errors.New("полный ход каждой оси должен быть положительным")
		}
		err = saveCorners(path, c)
	}
	if err != nil {
		return err
	}
	return json.NewEncoder(os.Stdout).Encode(c)
}

func saveCorners(path string, c cornerProfile) error {
	data, e := json.Marshal(c)
	if e != nil {
		return e
	}
	dir := filepath.Dir(path)
	if e = os.MkdirAll(dir, 0700); e != nil {
		return e
	}
	file, e := os.CreateTemp(dir, ".travel-*")
	if e != nil {
		return e
	}
	defer os.Remove(file.Name())
	_, e = file.Write(data)
	closeErr := file.Close()
	if e != nil {
		return e
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(file.Name(), path)
}

const cornerPrompt = "Где уже стоит поднятая ручка?\nВЛ / TL — верхний левый     ВП / TR — верхний правый\nНЛ / BL — нижний левый      НП / BR — нижний правый"

func (c cornerProfile) resolve(key string) (sheet.Point, bool, error) {
	p := sheet.UpperRightStop
	switch strings.ToUpper(key) {
	case "ВП", "TR", "R":
		return p, true, nil
	case "ВЛ", "TL":
		p.X -= c.Width
	case "НП", "BR":
		p.Y += c.Height
	case "НЛ", "BL":
		p.X -= c.Width
		p.Y += c.Height
	default:
		return sheet.Point{}, false, nil
	}
	if !c.valid() {
		return sheet.Point{}, true, errors.New("полный ход ещё не сохранён. Откройте настройку углов в панели или выберите верхний правый упор, если ручка уже там")
	}
	return p, true, nil
}

func (c cornerProfile) inside(p sheet.Point) bool {
	if p.X <= sheet.Bed.TipLeft+sheet.Tolerance || p.X >= sheet.Bed.TipRight-sheet.Tolerance || p.Y <= sheet.Bed.TipTop+sheet.Tolerance || p.Y >= sheet.Bed.TipBottom-sheet.Tolerance {
		return false
	}
	return !c.valid() || (p.X > sheet.UpperRightStop.X-c.Width+sheet.Tolerance && p.Y < sheet.UpperRightStop.Y+c.Height-sheet.Tolerance)
}

func (c cornerProfile) checkJob(job *sheet.Job) error {
	if job.Home != nil && !c.inside(*job.Home) {
		return errors.New("парковка за пределами хода от выбранного угла")
	}
	for _, line := range job.Strokes {
		for _, p := range line {
			if !c.inside(p) {
				return fmt.Errorf("штрих X%.1f Y%.1f достигает предела хода", p.X, p.Y)
			}
		}
	}
	return nil
}

func cornerEntry(clip sheet.Clip, p sheet.Point) error {
	// The right and bottom stops may overhang the printed grid. Preserve
	// obstacle checks all the way from the stop to the free rectangle.
	right, bottom := float64(sheet.Bed.GridWidth), float64(sheet.Bed.GridHeight)
	if p.X < sheet.Bed.TipLeft || p.X > sheet.Bed.TipRight || p.Y < sheet.Bed.TipTop || p.Y > sheet.Bed.TipBottom ||
		(clip.Edge == "left" && p.X <= clip.Depth+sheet.Tolerance) ||
		(clip.Edge == "top" && p.Y <= clip.Depth+sheet.Tolerance) ||
		(clip.Edge == "right" && p.X >= right-clip.Depth-sheet.Tolerance) || (clip.Edge == "bottom" && p.Y >= bottom-clip.Depth-sheet.Tolerance) ||
		!clip.Allows(sheet.Point{X: math.Min(math.Max(p.X, sheet.Bed.TipLeft+1), right-1), Y: math.Min(math.Max(p.Y, sheet.Bed.TipTop+1), bottom-1)}) {
		return errors.New("точка за пределами хода ручки или путь из угла перекрывает зажим")
	}
	return nil
}
