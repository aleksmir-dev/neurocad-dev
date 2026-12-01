# neurocad_dev/back/security/config.py

from __future__ import annotations

ALGORITHM = "HS256"
PASSWORD_HASH_N: int = 2**14
PASSWORD_HASH_R: int = 8
PASSWORD_HASH_P: int = 1
