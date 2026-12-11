package com.example.shop.web;

import com.example.shop.service.ItemService;
import com.example.shop.model.*;
import com.example.shop.missing.Thing;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ItemController {
    private final ItemService service;

    public ItemController(ItemService service) {
        this.service = service;
    }

    @GetMapping(Routes.ITEMS)
    public Item first() {
        return service.all().get(0);
    }
}
