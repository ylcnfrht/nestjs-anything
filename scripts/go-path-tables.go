// Prints the test tables of Go's path package (path_test.go, match_test.go) as JSON:
// {"cleantests": [["", "."], ...], "jointests": [[["a","b"], "a/b"], ...], "matchTests": [["abc","abc"], ...]}.
// Each row keeps its string literals in order; a nested []string{...} becomes an array. Read with go/ast, not
// copied by hand. Usage: go run tools/tables.go "$(go env GOROOT)/src/path"
package main

import (
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"strconv"
)

func strings(e ast.Expr) []any {
	var out []any
	switch v := e.(type) {
	case *ast.BasicLit:
		if v.Kind == token.STRING {
			s, err := strconv.Unquote(v.Value)
			if err != nil {
				panic(err)
			}
			out = append(out, s)
		}
	case *ast.CompositeLit:
		if _, ok := v.Type.(*ast.ArrayType); ok {
			list := []any{}
			for _, el := range v.Elts {
				list = append(list, strings(el)...)
			}
			out = append(out, list)
		} else {
			for _, el := range v.Elts {
				out = append(out, strings(el)...)
			}
		}
	case *ast.KeyValueExpr:
		out = append(out, strings(v.Value)...)
	}
	return out
}

func main() {
	tables := map[string][][]any{}
	for _, name := range []string{"path_test.go", "match_test.go"} {
		f, err := parser.ParseFile(token.NewFileSet(), filepath.Join(os.Args[1], name), nil, 0)
		if err != nil {
			panic(err)
		}
		for _, d := range f.Decls {
			g, ok := d.(*ast.GenDecl)
			if !ok || g.Tok != token.VAR {
				continue
			}
			for _, spec := range g.Specs {
				vs := spec.(*ast.ValueSpec)
				for i, v := range vs.Values {
					lit, ok := v.(*ast.CompositeLit)
					if !ok {
						continue
					}
					if _, ok := lit.Type.(*ast.ArrayType); !ok {
						continue
					}
					rows := [][]any{}
					for _, el := range lit.Elts {
						rows = append(rows, strings(el))
					}
					tables[vs.Names[i].Name] = rows
				}
			}
		}
	}
	json.NewEncoder(os.Stdout).Encode(tables)
}
