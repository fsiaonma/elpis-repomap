package handlers

import "example.com/shop/store"

// Not a use: store.Extra() in a comment.
func list(s *store.Store) []store.Item {
	note := "store.Extra() in a string"
	_ = note
	return s.All()
}
