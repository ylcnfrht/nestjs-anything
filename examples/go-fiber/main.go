package main

import (
	"os"

	"github.com/gofiber/fiber/v2"
)

func main() {
	app := fiber.New()
	api := app.Group("/api")
	api.Get("/users/:id", getUser)
	api.Post("/users", func(c *fiber.Ctx) error { return c.SendStatus(201) })
	app.Listen("127.0.0.1:" + os.Getenv("PORT"))
}

func getUser(c *fiber.Ctx) error { return c.JSON(fiber.Map{"id": c.Params("id")}) }
