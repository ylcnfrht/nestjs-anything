package main

import (
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
)

func main() {
	r := gin.Default()
	r.GET("/health", func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"ok": true}) })
	api := r.Group("/api")
	users := api.Group("/users")
	users.GET("/:id", authRequired, getUser)
	users.POST("", createUser)
	r.Run("127.0.0.1:" + os.Getenv("PORT"))
}

// getUser answers 404 when the user doesn't exist.
func getUser(c *gin.Context) {
	u, ok := store[c.Param("id")]
	if !ok {
		c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
		return
	}
	c.JSON(http.StatusOK, u)
}

var store = map[string]gin.H{"1": {"id": 1, "name": "Ada"}}

func createUser(c *gin.Context) { c.Status(http.StatusCreated) }

func authRequired(c *gin.Context) { c.Next() }
