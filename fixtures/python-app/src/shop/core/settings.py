import os

try:
    import yaml
except ImportError:  # optional dependency
    yaml = None

DATABASE_URL = os.environ.get("DATABASE_URL", "sqlite://")
