from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from . import settings
from .models import *


def connect(url: str = "") -> None:
    create_engine(url or settings.DATABASE_URL)


def query(model, **filters):
    return []
