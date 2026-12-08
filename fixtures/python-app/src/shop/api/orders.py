from __future__ import annotations

from typing import TYPE_CHECKING

from fastapi import APIRouter

from ..core import db
from ..core.models import Order
from .users import current_user

if TYPE_CHECKING:
    from ..core.db import Session
    from sqlalchemy.orm import Query

router = APIRouter()


@router.get("/orders")
def list_orders(session: Session = None) -> list[Order]:
    user = current_user()
    return db.query(Order, owner=user)
