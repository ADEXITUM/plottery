package plotter

import (
	"fmt"
	"strings"

	"plottery.local/agent/internal/motion"
	"plottery.local/agent/internal/sheet"
)

func (c *console) openFile() error {
	if c.total > 1 {
		fmt.Fprintln(c.out, "Следующее задание откроется после завершения этой страницы.")
		return nil
	}
	path, err := c.ask("Введите путь к следующему файлу .plottery.json или перетащите его в это окно. После открытия проверьте сторону и укладку по меткам. Enter — отмена.")
	if err != nil {
		return err
	}
	if path == "" {
		return nil
	}
	next, err := sheet.Load(strings.Trim(path, "\""))
	if err == nil {
		err = c.loadNext(next)
	}
	if err != nil {
		fmt.Fprintf(c.out, "Остаётся прежнее задание. Новый лист не открыт: %v\n", err)
		return nil
	}
	fmt.Fprintf(c.out, "Открыт лист %s. Привязка X %.1f Y %.1f.\n", path, c.origin.Grid.X, c.origin.Grid.Y)
	return nil
}

func (c *console) park(action string) error {
	park := sheet.NotebookPark
	if action == "T" {
		if c.fromCorner {
			fmt.Fprintln(c.out, "С этой привязкой верхний упор на Y22.")
			return nil
		}
		park = sheet.NotebookTop
	}
	if !c.job.Clip.Allows(park) || (c.fromCorner && !c.s.corners.inside(park)) {
		fmt.Fprintln(c.out, "Точка парковки перекрыта зажимом.")
		return nil
	}
	if err := c.s.travelTo(c.origin.Target(park, 0)); err != nil {
		return err
	}
	c.origin = motion.Origin{Grid: park, Work: c.s.current}
	fmt.Fprintf(c.out, "Парковка X%g Y%g. Каретка вернётся сюда после письма.\n", park.X, park.Y)
	return nil
}

func (c *console) outline() error {
	lo, hi := c.job.InkBounds()
	frame := sheet.Job{Clip: c.job.Clip, Strokes: [][]sheet.Point{{lo, {X: hi.X, Y: lo.Y}, hi, {X: lo.X, Y: hi.Y}, lo}}}
	if err := c.s.follow(&frame, c.origin, 0, nil); err != nil {
		return err
	}
	fmt.Fprintln(c.out, "Рамка пройдена. Каретка вернулась в точку привязки.")
	return nil
}

func (c *console) speeds() error {
	raw, err := c.ask(fmt.Sprintf("Введите скорости переезда, письма и, по желанию, Z в мм/мин через запятую. Например, 5000,5000,1200. При двух числах Z = %d. Enter — оставить текущие.", penFeed))
	if err != nil {
		return err
	}
	if raw == "" {
		return nil
	}
	travel, writing, z, err := ParseSheetFeeds(raw)
	if err != nil {
		fmt.Fprintln(c.out, err)
		return nil
	}
	c.s.travelFeed, c.s.writeFeed, c.s.zFeed = travel, writing, z
	return nil
}

func (c *console) firstStroke() error {
	start := c.job.Strokes[0][0] // sheet.Read validated every point and the pen-up travel area.
	if err := c.s.travelTo(c.origin.Target(start, 0)); err != nil {
		return err
	}
	c.origin = motion.Origin{Grid: start, Work: c.s.current}
	fmt.Fprintf(c.out, "У первого штриха. Точка привязки теперь X %.2f, Y %.2f мм по сетке.\n", start.X, start.Y)
	return nil
}
