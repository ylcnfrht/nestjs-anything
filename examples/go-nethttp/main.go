package main

import (
	"net/http"
	"os"
)

type server struct{}

func (s *server) getUser(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Write([]byte(`{"id":"` + r.PathValue("id") + `"}`))
}

func main() {
	s := &server{}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /users/{id}", s.getUser)
	mux.HandleFunc("/files/{path...}", func(w http.ResponseWriter, r *http.Request) {})
	http.ListenAndServe("127.0.0.1:"+os.Getenv("PORT"), mux)
}
