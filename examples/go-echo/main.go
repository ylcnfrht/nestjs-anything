package main

import (
	"net/http"
	"os"

	"github.com/labstack/echo/v4"
)

func main() {
	e := echo.New()
	e.HideBanner = true
	e.GET("/health", func(c echo.Context) error { return c.JSON(http.StatusOK, map[string]bool{"ok": true}) })
	v1 := e.Group("/v1")
	v1.GET("/users/:id", getUser)
	v1.DELETE("/users/:id", deleteUser)
	e.Start("127.0.0.1:" + os.Getenv("PORT"))
}

func getUser(c echo.Context) error {
	if c.Param("id") != "1" {
		return echo.NewHTTPError(http.StatusNotFound, "user not found")
	}
	return c.JSON(http.StatusOK, map[string]any{"id": 1, "name": "Ada"})
}

func deleteUser(c echo.Context) error { return c.NoContent(http.StatusNoContent) }
