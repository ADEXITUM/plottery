package plotter

import (
	"errors"
	"fmt"
	"time"

	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

func (c *console) print(action string) error {
	down := 0.
	var rightDepth float64
	if action == "3" {
		if c.depth == 0 {
			fmt.Fprintln(c.out, "Сначала проверьте касание.")
			return nil
		}
		down = c.depth
		if c.s.liftSetting != "" && c.s.lift == 0 {
			if c.s.scenario {
				fmt.Fprintln(c.out, "Перед письмом откройте S и выберите H для проверки дополнительного подъёма.")
			} else {
				fmt.Fprintln(c.out, "Перед письмом проверьте дополнительный подъём пунктом H. Он используется на дальних переездах и при возврате.")
			}
			return nil
		}
		if c.paired {
			var err error
			rightDepth, err = c.baseSetting.forFace(c.following[0].Face).load()
			if err != nil || rightDepth == 0 || c.s.lift*rightDepth >= 0 {
				fmt.Fprintln(c.out, "Для правой страницы проверьте касание и подъём через «Пробу пера». Обе страницы ждут запуска.")
				return nil
			}
		}
	}
	if (action == "3" || c.atCorner() || c.paired) && c.job.Home != nil && c.origin.Grid != *c.job.Home {
		if err := c.s.travelTo(c.origin.Target(*c.job.Home, 0)); err != nil {
			return err
		}
		c.origin = motion.Origin{Grid: *c.job.Home, Work: c.s.current}
	}
	started := time.Now()
	if c.paired && c.job.UprightHatch {
		if err := c.s.runUprightHatch(c.job, c.following[0], c.origin, down, rightDepth, c.ask, c.out); err != nil {
			return err
		}
		c.done = true
		return nil
	}
	if err := c.s.follow(c.job, c.origin, down, c.progress(c.currentPage, len(c.job.Strokes))); err != nil {
		return err
	}
	if c.paired {
		right := c.following[0]
		fmt.Fprintln(c.out, "Левая страница пройдена. Переход к правой.")
		if err := c.s.follow(right, c.origin, rightDepth, c.progress(2, len(right.Strokes))); err != nil {
			return err
		}
	}
	if c.s.scenario {
		if down == 0 {
			fmt.Fprintf(c.out, "Прогон в воздухе завершён. Ручка поднята на X%.1f Y%.1f.\n", c.origin.Grid.X, c.origin.Grid.Y)
			return nil
		}
		fmt.Fprintf(c.out, "Письмо завершено. Ручка поднята на X%.1f Y%.1f.\n", c.origin.Grid.X, c.origin.Grid.Y)
		c.done = true
		return nil
	}
	fmt.Fprintf(c.out, "Лист пройден за %s. Каретка вернулась в точку привязки.\n", time.Since(started).Round(time.Second))
	if action == "3" {
		c.finishedCurrent = true
	}
	if action == "3" && c.total > 1 {
		if c.currentPage == c.total {
			fmt.Fprintln(c.out, "Очередь завершена. Ручка поднята.")
			c.done = true
			return nil
		}
		if err := c.loadNext(c.following[c.currentPage-1]); err != nil {
			return err
		}
		c.currentPage++
		fmt.Fprintln(c.out, "Ручка поднята. Когда бумага готова и касание проверено, выберите 3 для начала страницы.")
	}
	return nil
}

func (c *console) progress(page, count int) func(int) {
	return func(i int) {
		if i%10 == 0 || i == count {
			if c.total > 1 {
				fmt.Fprintf(c.out, "Страница %d/%d · ", page, c.total)
			}
			fmt.Fprintf(c.out, "Передано штрихов %d/%d\n", i, count)
		}
	}
}

func (c *console) loadNext(next *sheet.Job) error {
	switch {
	case c.atCorner():
		if err := cornerEntry(next.Clip, c.point); err != nil {
			return err
		}
	case !next.Clip.Allows(c.origin.Grid):
		return errors.New("текущая точка привязки перекрыта новым зажимом")
	}
	if c.fromCorner {
		if err := c.s.corners.checkJob(next); err != nil {
			return err
		}
	}
	var previous *sheet.Job
	if c.finishedCurrent {
		previous = c.job
	}
	fmt.Fprintln(c.out, pageChangeInstruction(previous, next))
	if next.Face != c.job.Face {
		c.depth = c.s.loadPageCalibration(c.baseSetting, next.Face, c.out)
	}
	c.job = next
	c.finishedCurrent = false
	PrintSheetInfo(c.out, c.job)
	return nil
}
