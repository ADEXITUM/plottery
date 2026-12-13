package grbl

import (
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
)

func Numbers(s string, n int) ([]float64, error) {
	fields := strings.Split(s, ",")
	if len(fields) != n {
		return nil, fmt.Errorf("ожидалось %d координат", n)
	}
	vals := make([]float64, n)
	for i, field := range fields {
		v, err := strconv.ParseFloat(strings.TrimSpace(field), 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
			return nil, errors.New("неверная координата")
		}
		vals[i] = v
	}
	return vals, nil
}

type Position [3]float64
type Status struct {
	State, Frame string
	Pos          Position
}

func ParseStatus(line, expectedPins string) (Status, error) {
	var st Status
	if !strings.HasPrefix(line, "<") || !strings.HasSuffix(line, ">") {
		return st, errors.New("нет отчёта GRBL")
	}
	fields := strings.Split(line[1:len(line)-1], "|")
	st.State = fields[0]
	pins := ""
	seenPins := false
	for _, field := range fields[1:] {
		key, val, hasValue := strings.Cut(field, ":")
		if !hasValue {
			return st, errors.New("некорректное поле отчёта")
		}
		switch key {
		case "Pn":
			if seenPins {
				return st, errors.New("повтор поля Pn в отчёте")
			}
			pins = val
			seenPins = true
			if val != "" && expectedPins == "" {
				return st, fmt.Errorf("блокировка: активны входы Pn:%s", val)
			}
		case "WPos", "MPos":
			if st.Frame != "" {
				return st, errors.New("неоднозначная система координат")
			}
			xyz, err := Numbers(val, 3)
			if err != nil {
				return st, err
			}
			st.Frame = key
			copy(st.Pos[:], xyz)
		}
	}
	if pins != expectedPins {
		return st, fmt.Errorf("изменились входы: ожидалось Pn:%s, получено Pn:%s", expectedPins, pins)
	}
	if st.Frame == "" {
		return st, errors.New("в отчёте отсутствуют координаты XYZ")
	}
	return st, nil
}

func (st Status) Idle() error {
	if st.State != "Idle" {
		return fmt.Errorf("ожидался Idle, контроллер сообщил %s", st.State)
	}
	return nil
}
