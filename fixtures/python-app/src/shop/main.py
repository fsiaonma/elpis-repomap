import logging
import os, sys

from fastapi import FastAPI

from shop.api import orders, users
from shop.core.db import (
    Session,
    connect,
)
from . import plugins

log = logging.getLogger(__name__)
app = FastAPI()
app.include_router(orders.router)
app.include_router(users.router)


def start() -> None:
    connect(os.environ.get("DATABASE_URL", ""))
    plugins.load_all()
    log.info("started with %s", sys.argv)
