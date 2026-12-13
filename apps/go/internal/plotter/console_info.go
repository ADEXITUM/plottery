package plotter

import (
	"fmt"
	"io"

	"plottery.local/agent/internal/sheet"
)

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
