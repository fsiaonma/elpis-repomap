"""Fill the database with sample rows. Run from this directory."""
import helpers
from shop.core.db import connect
from shop.core.models import User

connect()
helpers.say(User(name="sample"))
