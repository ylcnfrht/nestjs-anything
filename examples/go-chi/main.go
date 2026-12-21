package main

import (
	"net/http"
	"os"

	"github.com/go-chi/chi/v5"
)

func main() {
	r := chi.NewRouter()
	r.Get("/health", health)
	r.Route("/api/users", func(r chi.Router) {
		r.Get("/", listUsers)
		r.Get("/{id}", getUser)
	})
	http.ListenAndServe("127.0.0.1:"+os.Getenv("PORT"), r)
}

func health(w http.ResponseWriter, r *http.Request) { w.Write([]byte(`{"ok":true}`)) }
func listUsers(w http.ResponseWriter, r *http.Request) {}
func getUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	http.Error(w, "user "+id+" not found", http.StatusNotFound)
}
