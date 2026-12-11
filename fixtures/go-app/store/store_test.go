package store

import "testing"

func TestOpen(t *testing.T) {
	s := Open("test.db")
	if len(s.All()) != 0 {
		t.Fatal("a new store is empty")
	}
}
