"""Request-scoped context variables shared across middleware, services, and logs."""

from contextvars import ContextVar

request_id_var: ContextVar[str] = ContextVar("request_id", default="")


def get_request_id() -> str:
    """Return the active request correlation ID (empty string outside a request)."""
    return request_id_var.get()
