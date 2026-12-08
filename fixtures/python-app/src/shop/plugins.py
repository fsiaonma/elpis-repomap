import importlib

NAMES = ["shop.api.orders"]


def load_all() -> None:
    for name in NAMES:
        importlib.import_module(name)
    # The name is written out here, so the graph can follow it.
    importlib.import_module("shop.core.settings")
