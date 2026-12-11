package main

import (
	"fmt"

	"example.com/shop/internal/handlers"
	"example.com/shop/store"
	"github.com/gin-gonic/gin"
)

func main() {
	s := store.Open("shop.db")
	r := gin.Default()
	handlers.Register(r, s)
	fmt.Println("shop", version)
	_ = r.Run(":8080")
}
