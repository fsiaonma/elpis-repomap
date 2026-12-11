package com.example.shop.service;

final class Prices {
    private Prices() {}

    static int round(double price) {
        return (int) Math.round(price);
    }
}
