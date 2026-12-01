# neurocad_dev/back/ratelimit.py

"""In-process rate limiting — a sliding window per key.

Deliberately simple: a dict of deque[timestamp]. Good enough for a single
process; behind several workers set a real limiter (redis) by overriding
``RateLimiter`` in ``AuthManager``.
"""

from __future__ import annotations

import time
from collections import defaultdict, deque

from neurocad_dev.back.errors import RateLimited

__all__ = ["RateLimiter"]


class RateLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str, limit: int, window: int, *, message: str = "") -> None:
        if limit <= 0:
            return
        now = time.monotonic()
        bucket = self._hits[key]
        while bucket and now - bucket[0] > window:
            bucket.popleft()
        if len(bucket) >= limit:
            retry = int(window - (now - bucket[0])) + 1
            raise RateLimited(message or f"Слишком много попыток. Повторите через {retry} с.")
        bucket.append(now)

    def reset(self, key: str) -> None:
        self._hits.pop(key, None)

    def clear(self) -> None:
        self._hits.clear()
