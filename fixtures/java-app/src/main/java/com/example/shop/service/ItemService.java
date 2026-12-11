package com.example.shop.service;

import com.example.shop.model.Item;
import java.util.List;
import static com.example.shop.service.Prices.round;

public class ItemService {
    // Not a use: Category in a comment.
    private final String label = "Category in a string";

    public List<Item> all() {
        return List.of(new Item("apple", round(1.2)));
    }
}
