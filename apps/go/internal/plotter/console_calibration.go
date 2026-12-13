package plotter

import (
	"errors"
	"fmt"
	"math"

	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

func (c *console) setHeight() error {
	raw, e := c.ask("Сдвиг Z в сторону бумаги от текущей поднятой позиции, мм со знаком (0.1…5). После сдвига кончик должен остаться над листом. Старые настройки касания и подъёма будут сброшены. Enter — отмена.")
	if e != nil {
		return e
	}
	if raw == "" {
		return nil
	}
	shift, e := parsePenTravel(raw, 5)
	if e != nil {
		fmt.Fprintln(c.out, e)
		return nil
	}
	for _, face := range sheet.PaperFaces {
		if e = c.baseSetting.forFace(face).save(0); e != nil {
			return e
		}
	}
	if e = c.s.liftSetting.save(0); e != nil {
		return e
	}
	c.depth, c.s.lift = 0, 0
	if e = c.s.move(c.origin.Target(c.origin.Grid, shift), touchFeed); e != nil {
		return e
	}
	c.origin.Work = c.s.current
	c.referenceShift = shift
	fmt.Fprintf(c.out, "Обычная высота WPos Z %.3f. Проверьте ход H и касание.\n", c.s.current[2])
	return nil
}

func (c *console) tryLift() error {
	direction := c.depth
	if direction == 0 {
		direction = c.referenceShift
	}
	if direction == 0 {
		fmt.Fprintln(c.out, "Сначала укажите проверенный ход письма, чтобы определить направление подъёма.")
		return nil
	}
	raw, e := c.ask("Сколько мм свободно вверх от обычного поднятого положения? Введите положительную величину 0.1…5. Каретка поднимет ручку на месте. 0 — снять настройку, Enter — отмена.")
	if e != nil {
		return e
	}
	if raw == "" {
		return nil
	}
	if raw == "0" {
		if e = c.s.liftSetting.save(0); e != nil {
			return e
		}
		c.s.lift = 0
		return nil
	}
	extra, e := parsePenTravel(raw, 5)
	if e != nil || extra <= 0 {
		fmt.Fprintln(c.out, "Укажите величину от 0.1 до 5 мм.")
		return nil
	}
	lift := -math.Copysign(extra, direction)
	if e = c.s.liftSetting.save(0); e != nil {
		return e
	}
	c.s.lift = 0
	if e = c.s.move(c.origin.Target(c.origin.Grid, lift), touchFeed); e != nil {
		return e
	}
	ok, answerErr := c.ask("Ручка поднялась свободно? 1 — сохранить и вернуть на обычную высоту. Enter — вернуть без сохранения. При стуке введите ! для выхода на месте.")
	if answerErr != nil {
		return answerErr
	}
	if ok == "!" {
		return errors.New("проба прервана на месте. Проверьте фактическую высоту перед новой привязкой")
	}
	if e = c.s.move(c.origin.Work, touchFeed); e != nil {
		return e
	}
	if ok == "1" {
		if e = c.s.liftSetting.save(lift); e != nil {
			return e
		}
		c.s.lift = lift
	}
	return nil
}

func (c *console) saveDepth() error {
	raw, err := c.ask("Введите ход ручки со знаком в мм для этой ручки и бумаги. 0 — забыть, Enter — отмена. Сохранение не двигает каретку.")
	if err != nil {
		return err
	}
	if raw == "" {
		return nil
	}
	var d float64
	if raw != "0" {
		d, err = parsePenDepth(raw)
		if err != nil {
			fmt.Fprintln(c.out, err)
			return nil
		}
	}
	if err = c.s.penSetting.save(d); err != nil {
		return err
	}
	c.depth = d
	if c.s.lift*d >= 0 {
		c.s.lift = 0
		if err = c.s.liftSetting.save(0); err != nil {
			return err
		}
	}
	return nil
}

func (c *console) adjustDepth(action string) error {
	if c.depth == 0 {
		fmt.Fprintln(c.out, "Сначала проверьте касание на этой стороне.")
		return nil
	}
	adjust := -.3
	if action == "+" {
		adjust = .3
	}
	magnitude := math.Round((math.Abs(c.depth)+adjust)*1000) / 1000
	if magnitude < .1 || magnitude > 10 {
		fmt.Fprintln(c.out, "Ход выходит за диапазон 0,1–10 мм. Сохранено предыдущее значение.")
		return nil
	}
	nextDepth := math.Copysign(magnitude, c.depth)
	if err := c.s.penSetting.save(nextDepth); err != nil {
		return err
	}
	c.depth = nextDepth
	fmt.Fprintf(c.out, "Ход для этой стороны %g мм. Каретка на месте.\n", c.depth)
	return nil
}

func (c *console) probe(action string) error {
	startKey := "5"
	if c.s.scenario {
		startKey = "K"
	}
	lineEnd := sheet.Point{X: c.origin.Grid.X + 10, Y: c.origin.Grid.Y}
	direction := "вправо"
	if (c.job.Face == "upper" || c.job.Face == "lower") && !c.job.UprightHatch {
		lineEnd = sheet.Point{X: c.origin.Grid.X, Y: c.origin.Grid.Y - 10}
		direction = "к меньшему Y вдоль строки"
	}
	if !c.job.OnPaper(c.origin.Grid) {
		fmt.Fprintf(c.out, "Точка касания вне листа. Подведите ручку к первому штриху командой %s.\n", startKey)
		return nil
	}
	instruction := "После ввода держатель пройдёт этот ход и вернётся."
	if action == "4" {
		if !c.job.OnPaper(lineEnd) {
			fmt.Fprintf(c.out, "Пробная линия выходит за край листа. Подведите ручку к первому штриху командой %s.\n", startKey)
			return nil
		}
		if !c.job.Clip.Allows(lineEnd) || (c.fromCorner && !c.s.corners.inside(lineEnd)) {
			fmt.Fprintf(c.out, "Для линии требуется 10 мм свободной рабочей зоны %s от точки привязки.\n", direction)
			return nil
		}
		instruction = fmt.Sprintf("Проверьте, что под кончиком и на 10 мм %s лежит бумага. Ручка проведёт линию, поднимется и вернётся.", direction)
	}
	raw, err := c.ask(instruction + " Введите ход Z со знаком в мм от поднятой ручки (0.1…10 по модулю, направление по настройке «Пера»). Enter — отмена.")
	if err != nil {
		return err
	}
	if raw == "" {
		return nil
	}
	d, err := parsePenDepth(raw)
	if err != nil {
		fmt.Fprintln(c.out, err)
		return nil
	}
	if err = c.s.checkPosition(); err != nil {
		return err
	}
	if err = c.s.penSetting.save(0); err != nil {
		return err
	}
	c.depth = 0
	if c.s.lift*d >= 0 {
		c.s.lift = 0
		if err = c.s.liftSetting.save(0); err != nil {
			return err
		}
	}
	confirmation := "Касание лёгкое, после возврата кончик над бумагой? 1 — да, Enter — повторить настройку."
	if action == "4" {
		line := sheet.Job{Clip: c.job.Clip, Strokes: [][]sheet.Point{{c.origin.Grid, lineEnd}}}
		if err := c.s.follow(&line, c.origin, d, func(int) {}); err != nil {
			return err
		}
		confirmation = "На бумаге сплошная линия 10 мм без продавливания, ручка поднялась один раз и вернулась без стука? 1 — да, Enter — повторить настройку."
	} else {
		path := motion.Path{Last: c.s.current}
		path.Move(c.origin.Target(c.origin.Grid, d), touchFeed)
		path.Move(c.origin.Work, touchFeed)
		if err = c.s.stream(path, nil); err != nil {
			return err
		}
	}
	ok, err := c.ask(confirmation)
	if err != nil {
		return err
	}
	if ok == "1" {
		if err = c.s.penSetting.save(d); err != nil {
			return err
		}
		c.depth = d
	}
	return nil
}
