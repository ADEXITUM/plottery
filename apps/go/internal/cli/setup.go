package cli

import (
	"errors"
	"flag"
	"os"

	"plottery.local/agent/internal/plotter"
)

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
	return plotter.ConfigureCorners(*port, *travel, os.Stdout)
}

func manualCommand(args []string) error {
	flags := flag.NewFlagSet("manual", flag.ContinueOnError)
	portName := flags.String("port", "", "порт плоттера")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if *portName == "" || flags.NArg() != 0 {
		return errors.New("manual -port COM3")
	}
	return plotter.RunManual(*portName, os.Stdin, os.Stdout)
}
