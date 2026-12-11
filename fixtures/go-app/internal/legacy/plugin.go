package legacy

import (
	_ "example.com/shop/internal/registry"
	"example.com/shop/missing"
)

func Load() {
	missing.Do()
}
