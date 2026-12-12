"""Small process-local sliding-window limit for login attempts."""

from collections import defaultdict, deque
from threading import Lock
from time import monotonic

from fastapi import HTTPException, Request, status

from app.core.config import settings


class LoginRateLimiter:
    """Limit login attempts per client IP in the current API process."""

    def __init__(self) -> None:
        self._attempts: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()
        self._window_seconds = 60.0

    def reset(self) -> None:
        """Clear counters; useful for isolated tests and local operations."""
        with self._lock:
            self._attempts.clear()

    def check(self, key: str) -> None:
        now = monotonic()
        cutoff = now - self._window_seconds
        with self._lock:
            for known_key in list(self._attempts):
                attempts = self._attempts[known_key]
                while attempts and attempts[0] <= cutoff:
                    attempts.popleft()
                if not attempts:
                    del self._attempts[known_key]

            attempts = self._attempts[key]
            if len(attempts) >= settings.login_rate_limit_per_minute:
                retry_after = max(1, int(self._window_seconds - (now - attempts[0])))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many attempts. Try again later.",
                    headers={"Retry-After": str(retry_after)},
                )
            attempts.append(now)


login_rate_limiter = LoginRateLimiter()


def enforce_login_rate_limit(request: Request) -> None:
    client_host = request.client.host if request.client is not None else "unknown"
    login_rate_limiter.check(client_host)


def enforce_registration_rate_limit(request: Request) -> None:
    client_host = request.client.host if request.client is not None else "unknown"
    login_rate_limiter.check(f"register:{client_host}")
