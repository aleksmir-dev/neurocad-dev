# neurocad_dev/utils/crypto.py

"""Symmetric encryption helpers (Fernet), module-agnostic.

Use for reversible secrets (API keys stored in the DB). One-way password
hashing lives in :mod:`neurocad_dev.utils.security` — do not confuse them.
"""

from __future__ import annotations

from cryptography.fernet import Fernet, InvalidToken

__all__ = [
    "Crypto",
    "CryptoError",
    "is_valid_key",
    "generate_key",
]


class CryptoError(Exception):
    """Raised when the payload cannot be decrypted."""


class Crypto:
    """Thin Fernet wrapper. ``key`` — base64 urlsafe 32-byte Fernet key."""

    def __init__(self, key: str | bytes) -> None:
        self._fernet = Fernet(_as_bytes(key))

    def encrypt(self, plaintext: str) -> str:
        """Encrypt ``plaintext`` and return a URL-safe token string."""
        return self._fernet.encrypt(plaintext.encode("utf-8")).decode("ascii")

    def decrypt(self, token: str) -> str:
        """Decrypt a token produced by :meth:`encrypt`.

        Raises :class:`CryptoError` for a wrong key or a corrupted token.
        """
        try:
            return self._fernet.decrypt(token.encode("ascii")).decode("utf-8")
        except (InvalidToken, ValueError) as exc:
            raise CryptoError("cannot decrypt token") from exc

    def decrypt_or_none(self, token: str | None) -> str | None:
        """Decrypt, returning ``None`` on any failure instead of raising."""
        if not token:
            return None
        try:
            return self.decrypt(token)
        except CryptoError:
            return None


def generate_key() -> str:
    """Return a fresh Fernet key: ``python -c "print(generate_key())"``."""
    return Fernet.generate_key().decode("ascii")


def is_valid_key(key: str | bytes) -> bool:
    """True when ``key`` parses as a Fernet key."""
    try:
        Fernet(_as_bytes(key))
    except (ValueError, TypeError):
        return False
    return True


def _as_bytes(key: str | bytes) -> bytes:
    return key.encode("ascii") if isinstance(key, str) else key
