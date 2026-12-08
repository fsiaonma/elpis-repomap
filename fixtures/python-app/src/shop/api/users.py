from fastapi import APIRouter

from shop.core.models import User

router = APIRouter()


def current_user() -> User:
    # Imported here to keep start-up fast.
    from shop.core import db

    return db.query(User)[0]
