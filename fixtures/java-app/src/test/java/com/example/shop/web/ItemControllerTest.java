package com.example.shop.web;

import org.junit.jupiter.api.Test;

class ItemControllerTest {
    @Test
    void firstItem() {
        ItemController controller = new ItemController(null);
        assert controller != null;
    }
}
