package handlers

import (
	"net/http"

	st "example.com/shop/store"
	"github.com/gin-gonic/gin"
)

// Register adds the routes of the shop.
func Register(r *gin.Engine, s *st.Store) {
	r.GET("/items", func(c *gin.Context) {
		c.JSON(http.StatusOK, list(s))
	})
}
