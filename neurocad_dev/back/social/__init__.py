# neurocad_dev/back/social/__init__.py

"""Social sign-in: Yandex, VK ID, Sber ID, Mail.ru, MAX."""

from __future__ import annotations

from neurocad_dev.back.social.providers import PROVIDERS, ProviderSpec, SocialProvider
from neurocad_dev.back.social.service import SocialService, verify_max_init_data

__all__ = ["PROVIDERS", "ProviderSpec", "SocialProvider", "SocialService", "verify_max_init_data"]
