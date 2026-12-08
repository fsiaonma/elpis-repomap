from dataclasses import dataclass


@dataclass
class User:
    name: str


@dataclass
class Order:
    owner: User
    total: float
