package cli

import (
	"errors"
	"flag"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestRepeatedInvocations(t *testing.T) {
	for _, args := range [][]string{{"-help"}, {"sheet", "-help"}, {"manual", "-help"}, {"corners", "-help"}} {
		if err := Run(args); !errors.Is(err, flag.ErrHelp) {
			t.Fatalf("%v: %v", args, err)
		}
	}
	for _, args := range [][]string{nil, {"-list", "-port", "dummy"}, {"manual"}, {"sheet"}, {"sheet", "-feeds", "-1,100", "file"}, {"-trial", "x", "-execute"}} {
		if Run(args) == nil {
			t.Fatalf("unexpected success for %v", args)
		}
	}
}

func TestSheetChecksWholeQueueOffline(t *testing.T) {
	file := filepath.Join(t.TempDir(), "job.json")
	data := `{"version":1,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"none"},"strokes":[[[35,55]]]}`
	if err := os.WriteFile(file, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
	if err := Run([]string{"sheet", file, file}); err != nil {
		t.Fatal(err)
	}
	if err := Run([]string{"sheet", file, file + ".missing"}); err == nil || !strings.Contains(err.Error(), ".missing") {
		t.Fatal(err)
	}
}
