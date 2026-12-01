# neurocad_dev/back/__init__.py

"""Built-in backend: authentication, users, admin API, bundled UI.

    from neurocad_dev.back import create_app

    app = create_app()     # .env: SECRET_KEY, DATABASE_URL="postgresql+asyncpg://...", ...

Nothing else is required — tables, the superadmin and the UI come along.
"""

from neurocad_dev.back.app import create_app
from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.settings import AuthSettings

__all__ = ["create_app", "AuthManager", "AuthSettings"]
