# neurocad_dev/starter/__init__.py

"""Optional built-in starter: DeepSeek chat, module menu and compatibility forms.

A neurocad-dev project usually mounts a SPA from ``neurocad_dev.front``. This
package is the *starter* on top of that SPA: a chat module backed by DeepSeek,
and the small set of endpoints the UI (ported from assistent-ai.ru) expects —
so a project that only runs ``create_app(starter=True)`` gets a working
product, not an empty shell.

    from neurocad_dev.back import create_app

    app = create_app(auto_discover="app.core", frontend="ui_dist", starter=True)

What it adds (all same-origin, cookie session coming from ``AuthManager``):

* ``/api/chats``            — list / save / load / delete chat sessions;
* ``/anthropic/v1/...``     — DeepSeek proxy (Anthropic-compatible messages,
                              files); the API key lives in the admin settings;
* ``/models``               — models the UI may choose from;
* ``/api/captcha``          — captcha challenge in the shape the UI renders;
* ``/api/menu``             — modules as sidebar entries ("Навигатор" first);
* ``/auth/custom-login``, ``/auth/custom-register``, ``/api/me/status``,
  ``/auth/oauth/available``, ``/auth/change-password``,
  ``/auth/forgot-password``, ``/auth/reset-password``, ``/auth/verify`` —
  thin adapters over the built-in ``/auth/*`` and ``/profile`` endpoints,
  only to make the ported forms work unchanged.

Disable it (``starter=False``, the default) and nothing is imported.
"""

from __future__ import annotations

from neurocad_dev.starter.models import ChatSession
from neurocad_dev.starter.router import build_starter_router

__all__ = ["ChatSession", "build_starter_router"]
