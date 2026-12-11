package store

// Store keeps the items of the shop in memory.
type Store struct {
	items map[string]Item
}

// Open returns an empty store.
func Open(path string) *Store {
	return &Store{items: map[string]Item{}}
}

// All lists every item.
func (s *Store) All() []Item {
	out := make([]Item, 0, len(s.items))
	for _, item := range s.items {
		out = append(out, item)
	}
	return out
}
