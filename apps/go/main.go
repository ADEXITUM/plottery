// Command agent runs the Plottery console. The Wails application lives in cmd/plottery.
package main

import (
	"errors"
	"flag"
	"fmt"
	"os"

	"plottery.local/agent/internal/cli"
)

func main() {
	if err := cli.Run(os.Args[1:]); err != nil && !errors.Is(err, flag.ErrHelp) {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
