//go:build desktop && (windows || darwin)

package main

import (
	"flag"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"reflect"
	"strings"
	"testing"

	"plottery.local/agent/internal/plotter"
)

var updateBridge = flag.Bool("update-bridge", false, "write the TypeScript contract for window.go.main.Desktop")

// Use the methods actually bound by Wails. Reading parameter names also detects
// swapped arguments of the same type, for example port and settingsPort.
func TestBridgeContract(t *testing.T) {
	const path = "../../../vue/src/plotter/bridge.d.ts"
	const command = "go -C apps/go test -tags dev,desktop ./cmd/plottery -run TestBridgeContract -update-bridge"
	var out strings.Builder
	fmt.Fprintf(&out, "// Generated from the Go Desktop binding. Update from the repository root with\n// %s\n", command)
	for _, model := range []any{plotter.Port{}, plotter.Status{}, ClipboardImage{}} {
		typ := reflect.TypeOf(model)
		fmt.Fprintf(&out, "export interface %s {\n", tsType(typ))
		for f := range typ.Fields() {
			name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
			if !f.IsExported() || name == "" || name == "-" {
				t.Fatalf("unmapped bridge field %v", f)
			}
			fmt.Fprintf(&out, "  %s: %s\n", name, tsType(f.Type))
		}
		out.WriteString("}\n")
	}
	names := argumentNames(t)
	desktop := reflect.TypeOf((*Desktop)(nil))
	out.WriteString("export interface Desktop {\n")
	for i := 0; i < desktop.NumMethod(); i++ {
		m := desktop.Method(i)
		args := names[m.Name]
		if len(args) != m.Type.NumIn()-1 {
			t.Fatalf("missing parameters for %s", m.Name)
		}
		for j, name := range args {
			typ := tsType(m.Type.In(j + 1))
			if m.Name == "PrintPageAtSpeed" && name == "speed" && typ == "string" {
				typ = "'standard' | 'fast'"
			}
			args[j] = name + ": " + typ
		}
		result := "void"
		n := m.Type.NumOut()
		if n > 0 && m.Type.Out(n-1) == reflect.TypeFor[error]() {
			n--
		}
		if n > 1 {
			t.Fatalf("unsupported result for %s", m.Name)
		}
		if n == 1 {
			result = tsType(m.Type.Out(0))
		}
		fmt.Fprintf(&out, "  %s(%s): Promise<%s>\n", m.Name, strings.Join(args, ", "), result)
	}
	out.WriteString("}\n")
	if *updateBridge {
		if err := os.WriteFile(path, []byte(out.String()), 0644); err != nil {
			t.Fatal(err)
		}
	}
	got, err := os.ReadFile(path)
	if err != nil || strings.ReplaceAll(string(got), "\r\n", "\n") != out.String() {
		t.Fatalf("Desktop changed. Review the generated diff after running %s", command)
	}
}

func tsType(t reflect.Type) string {
	switch t.Kind() {
	case reflect.String:
		return "string"
	case reflect.Bool:
		return "boolean"
	case reflect.Float64, reflect.Int, reflect.Uint64:
		return "number"
	case reflect.Pointer:
		return tsType(t.Elem()) + " | null"
	case reflect.Slice:
		return tsType(t.Elem()) + "[]"
	case reflect.Struct:
		if t.PkgPath() == reflect.TypeFor[plotter.Status]().PkgPath() {
			return "Plotter" + t.Name()
		}
		return t.Name()
	}
	panic("unsupported type " + t.String())
}

func argumentNames(t *testing.T) map[string][]string {
	result := map[string][]string{}
	for _, file := range []string{"bridge.go", "clipboard_image.go", "browser_print.go"} {
		f, err := parser.ParseFile(token.NewFileSet(), file, nil, parser.SkipObjectResolution)
		if err != nil {
			t.Fatal(err)
		}
		for _, decl := range f.Decls {
			fn, ok := decl.(*ast.FuncDecl)
			if !ok || fn.Recv == nil || !fn.Name.IsExported() {
				continue
			}
			for _, field := range fn.Type.Params.List {
				for _, name := range field.Names {
					result[fn.Name.Name] = append(result[fn.Name.Name], name.Name)
				}
			}
		}
	}
	return result
}
