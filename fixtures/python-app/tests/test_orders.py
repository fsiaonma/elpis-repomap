import pytest

from shop.api.orders import list_orders
from shop.missing import nothing


def test_list_orders() -> None:
    assert list_orders() == []
