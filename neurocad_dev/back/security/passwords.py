# neurocad_dev/back/security/passwords.py

"""Password hashing: scrypt (haslib, stdlib) with a per-hash salt.

Stored format (self-describing, upgradeable)::

    scrypt$<n>$<r>$<p>$<salt_hex>$<hash_hex>

Verification is constant-time and re-hashes with the *stored* parameters, so
old hashes keep working if the defaults change. Legacy hashes from
``neurocad_dev.utils.security`` (``scrypt$<salt>$<hash>``) are also accepted.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets

from neurocad_dev.back.security.config import (
    PASSWORD_HASH_N,
    PASSWORD_HASH_P,
    PASSWORD_HASH_R,
)

__all__ = ["hash_password", "verify_password", "needs_rehash"]

_PREFIX = "scrypt"


def _derive(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=32, maxmem=256 * n * r + 2**20)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = _derive(password, salt, PASSWORD_HASH_N, PASSWORD_HASH_R, PASSWORD_HASH_P)
    return "$".join(
        (_PREFIX, str(PASSWORD_HASH_N), str(PASSWORD_HASH_R), str(PASSWORD_HASH_P), salt.hex(), digest.hex())
    )


def verify_password(password: str, hashed: str | None) -> bool:
    if not password or not hashed:
        return False
    try:
        parts = hashed.split("$")
        if parts[0] != _PREFIX:
            return False
        if len(parts) == 3:  # legacy: scrypt$<salt>$<hash>
            n, r, p = PASSWORD_HASH_N, PASSWORD_HASH_R, PASSWORD_HASH_P
            salt_hex, digest_hex = parts[1], parts[2]
        elif len(parts) == 6:
            n, r, p = int(parts[1]), int(parts[2]), int(parts[3])
            salt_hex, digest_hex = parts[4], parts[5]
        else:
            return False
        expected = bytes.fromhex(digest_hex)
        actual = _derive(password, bytes.fromhex(salt_hex), n, r, p)
    except (ValueError, IndexError):
        return False
    return hmac.compare_digest(actual, expected)


def needs_rehash(hashed: str | None) -> bool:
    """True when the stored hash uses weaker parameters than the defaults."""
    if not hashed:
        return True
    parts = hashed.split("$")
    if len(parts) != 6:
        return True
    try:
        return (int(parts[1]), int(parts[2]), int(parts[3])) != (
            PASSWORD_HASH_N,
            PASSWORD_HASH_R,
            PASSWORD_HASH_P,
        )
    except ValueError:
        return True
