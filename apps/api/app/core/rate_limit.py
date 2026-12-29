"""Rate limiter protocol with an in-memory sliding-window MVP implementation.

Single-process limitation: counters are not shared across multiple API workers or replicas.
The RateLimiter protocol allows swapping in a Redis-backed implementation later without
changing route or service code.
"""

import math
import threading
import time
from collections import deque
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class RateLimitResult:
    """Outcome of one rate-limit check."""

    allowed: bool
    retry_after_seconds: int = 0


class RateLimiter(Protocol):
    """Interface for pluggable rate limiters."""

    def check(self, key: str, *, max_requests: int, window_seconds: int) -> RateLimitResult:
        """Record a hit and return whether the request is permitted."""
        ...


class InMemorySlidingWindowRateLimiter:
    """Thread-safe in-memory sliding window limiter suitable for single-instance MVP."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = {}

    def check(self, key: str, *, max_requests: int, window_seconds: int) -> RateLimitResult:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._hits.get(key)
            if bucket is None:
                bucket = deque()
                self._hits[key] = bucket

            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= max_requests:
                retry_after = max(1, math.ceil((bucket[0] + window_seconds) - now))
                return RateLimitResult(allowed=False, retry_after_seconds=retry_after)

            bucket.append(now)
            return RateLimitResult(allowed=True)

    def reset(self) -> None:
        """Clear all counters (used in automated tests)."""
        with self._lock:
            self._hits.clear()


default_rate_limiter = InMemorySlidingWindowRateLimiter()
