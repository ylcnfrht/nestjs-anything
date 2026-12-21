// A thin net/http wrapper around Go's standard library "path" package, unchanged.
// It is the legacy service that examples/go-path-to-nest ports to NestJS (see scripts/try-go-path.mjs).
// Every handler only reads the query, calls path.X and encodes the answer with encoding/json.
package main

import (
	"encoding/json"
	"net/http"
	"os"
	"path"
)

func reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

type result struct {
	Result any `json:"result"`
}

func one(f func(string) any) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		reply(w, http.StatusOK, result{f(r.URL.Query().Get("p"))})
	}
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /clean", one(func(p string) any { return path.Clean(p) }))
	mux.HandleFunc("GET /base", one(func(p string) any { return path.Base(p) }))
	mux.HandleFunc("GET /dir", one(func(p string) any { return path.Dir(p) }))
	mux.HandleFunc("GET /ext", one(func(p string) any { return path.Ext(p) }))
	mux.HandleFunc("GET /isabs", one(func(p string) any { return path.IsAbs(p) }))
	mux.HandleFunc("GET /split", func(w http.ResponseWriter, r *http.Request) {
		dir, file := path.Split(r.URL.Query().Get("p"))
		reply(w, http.StatusOK, struct {
			Dir  string `json:"dir"`
			File string `json:"file"`
		}{dir, file})
	})
	mux.HandleFunc("GET /join", func(w http.ResponseWriter, r *http.Request) {
		reply(w, http.StatusOK, result{path.Join(r.URL.Query()["e"]...)})
	})
	mux.HandleFunc("GET /match", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		matched, err := path.Match(q.Get("pattern"), q.Get("name"))
		if err != nil {
			reply(w, http.StatusBadRequest, struct {
				Error string `json:"error"`
			}{err.Error()})
			return
		}
		reply(w, http.StatusOK, struct {
			Matched bool `json:"matched"`
		}{matched})
	})
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	if err := http.ListenAndServe("127.0.0.1:"+port, mux); err != nil {
		panic(err)
	}
}
