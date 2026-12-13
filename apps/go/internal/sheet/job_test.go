package sheet

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLoadSheetBeforeOpeningPort(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sheet.json")
	base := `{"version":1,"device":"BtWriter","space":"grid-mm-right-down","clip":{"edge":"none","depth":24},"strokes":[[[25,23]]]} `
	for _, test := range []struct {
		from, to string
		valid    bool
	}{
		{"25,23", "25,22", false}, {"25,23", "25,22.1", true}, {"25,23", "25,19.999", false}, {"25,23", "8,23", false}, {"25,23", "9,23", true}, {"25,23", "30", false}, {"25,23", "30,null", false}, {"25,23", "25,23,11", false},
		{"25,23", "25,300", false}, {"25,23", "8.05,23", false}, {"none", "right", true}, {"none", "top", false},
		{"BtWriter", "Other", false}, {"grid-mm-right-down", "corner", false}, {"} ", "} {}", false},
	} {
		if err := os.WriteFile(path, []byte(strings.Replace(base, test.from, test.to, 1)), 0600); err != nil {
			t.Fatal(err)
		}
		_, err := Load(path)
		if (err == nil) != test.valid {
			t.Fatal(test, err)
		}
	}
}

func TestMeasuredPageLimits(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notebook.json")
	for _, tc := range []struct {
		paper, point string
		valid        bool
	}{
		{"[[30,-1.5],[178,208.5]]", "[35,200]", true},
		{"[[30,0],[178,208.5]]", "[35,209]", false}, // inside the bed, beyond the paper
		{"[[30,0],[178,208.5]]", "[29,80]", false},
		{"[[30,0],[178,208.5]]", "[177.95,80]", false},
		{"null", "[35,80]", false},
		{"[]", "[35,80]", false},
		{"[[30,0],[25,200]]", "[35,80]", false},
	} {
		data := fmt.Sprintf(`{"version":2,"space":"grid-mm-right-down","device":"BtWriter","clip":{"edge":"left","depth":23},"paper":%s,"strokes":[[%s]]}`, tc.paper, tc.point)
		if err := os.WriteFile(path, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := Load(path); (err == nil) != tc.valid {
			t.Fatal(tc, err)
		}
	}
}
