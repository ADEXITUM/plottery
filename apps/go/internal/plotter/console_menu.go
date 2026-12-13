package plotter

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"strings"

	"plottery.local/agent/internal/sheet"
)

// Keep Ctrl+C effective both during a move and while waiting for an operator.
func operatorLines(ctx context.Context, input io.Reader) <-chan string {
	ch := make(chan string)
	go func() {
		defer close(ch)
		scanner := bufio.NewScanner(input)
		for scanner.Scan() {
			select {
			case <-ctx.Done():
				return
			case ch <- strings.TrimSpace(scanner.Text()):
			}
		}
	}()
	return ch
}

func pageChangeInstruction(previous, next *sheet.Job) string {
	if sheet.SameOpenSpread(previous, next) {
		return "Оставьте разворот на месте. Следующая страница — на верхней половине стола."
	}
	if sheet.SameOpenSpread(next, previous) {
		return "Перелистните один лист. Совместите сгиб и линию клеток с метками. Следующая страница — на нижней половине стола."
	}
	switch next.Face {
	case "upper":
		return "Подготовьте свободную верхнюю половину по меткам."
	case "lower":
		return "Подготовьте свободную нижнюю половину по меткам."
	case "upright-left":
		return "Уложите левую страницу А4 по сетке, свободную половину положите на опору справа."
	case "upright-right":
		return "Уложите правую страницу А4 по сетке, свободную половину положите на опору слева."
	default:
		return "Уложите следующий лист по меткам."
	}
}

func scenarioAction(ask func(string) (string, error), out io.Writer, atStop bool, depth float64) (string, error) {
	for {
		menu := "\nK — показать, где начнётся первый штрих, поднятой ручкой"
		if !atStop {
			menu += "\nV — пройти весь рисунок в воздухе"
			if depth != 0 {
				menu += fmt.Sprintf("\nP — писать чернилами (ход %g мм)", depth)
			} else {
				menu += "\nДля письма проверьте касание в настройках."
			}
			menu += "\nS — настройки пера и скорости"
		}
		key, err := ask(menu + "\n0 или Enter — вернуться к выбору сценария")
		if err != nil {
			return "", err
		}
		switch strings.ToUpper(key) {
		case "", "0":
			return "0", nil
		case "K", "К":
			return "5", nil
		case "V", "В":
			if !atStop {
				return "2", nil
			}
		case "P", "П":
			if !atStop && depth != 0 {
				return "3", nil
			}
		case "S", "С":
			if atStop {
				break
			}
			option, err := ask("Настройки\n1 — проверить касание на месте\n4 — провести пробную линию 10 мм\n7 — задать ход письма\n+ или - — изменить нажим на 0,3 мм\nH — проверить дополнительный подъём\nB — изменить высоту поднятой ручки\n6 — изменить скорости\n8 — парковка X30 Y30\nEnter — назад")
			if err != nil {
				return "", err
			}
			switch strings.ToUpper(option) {
			case "1", "4", "7", "+", "-", "H", "B", "6", "8":
				return strings.ToUpper(option), nil
			case "", "0":
				continue
			}
		}
		fmt.Fprintln(out, "Сценарий уже выбран. Введите букву из меню.")
	}
}

func (c *console) menu() (string, error) {
	if c.s.scenario {
		return scenarioAction(c.ask, c.out, c.atCorner() && c.job.Home == nil, c.depth)
	}
	message := "1 — проба Z на месте, 2 — пройти задание поднятой ручкой, 4 — пробная линия 10 мм, 5 — подъехать поднятой ручкой к первому штриху задания, 0 — выход"
	if c.atCorner() {
		start := c.job.Strokes[0][0]
		message = fmt.Sprintf("5 — въехать с упора поднятой ручкой к X %.2f, Y %.2f мм. Проверьте просвет над краем бумаги по пути. 0 — выход.", start.X, start.Y)
	}
	if !c.atCorner() {
		message += "; 9 — показать рамку штрихов поднятой ручкой"
		message += "; 7 — сохранить или изменить ход ручки"
		if c.depth != 0 {
			message += fmt.Sprintf("; 3 — написать лист с ходом %g мм (та же установка ручки и бумаги)", c.depth)
			message += "; + или - — сильнее или слабее на 0,3 мм"
		}
	}
	if c.origin.Grid != sheet.NotebookPark && c.job.Clip.Allows(sheet.NotebookPark) {
		message += "; 8 — припарковать поднятую ручку на X30 Y30"
	}
	if !c.fromCorner && c.job.Clip.Allows(sheet.NotebookTop) {
		message += fmt.Sprintf("; T — к верху тетради X%g Y%g", sheet.NotebookTop.X, sheet.NotebookTop.Y)
	}
	message += fmt.Sprintf("; B — установить обычную высоту под поднятым держателем; H — проверить дополнительный подъём (%g мм); 6 — скорости переезда, письма и Z (%d, %d, %d); M — максимум XY 5000, Z 8000", c.s.lift, c.s.travelFeed, c.s.writeFeed, c.s.zFeed)
	if c.total == 1 {
		message += "; L — следующий лист"
	}
	return c.ask(message)
}
