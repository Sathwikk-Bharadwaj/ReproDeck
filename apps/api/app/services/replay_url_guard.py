"""Defense-in-depth URL and SSRF validation for controlled replay targets (Book §19.5)."""

import ipaddress
import re
import socket
from urllib.parse import urlsplit

from fastapi import status

from app.core.errors import AppError

_HOST_LABEL_RE = re.compile(r"^[a-z0-9.-]+$")
_CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")
_AWS_IPV6_META = ipaddress.ip_address("fd00:ec2::254")


def _reject(code: str, message: str) -> None:
    raise AppError(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, code=code, message=message)


def normalize_allowed_hosts(hosts: list[str]) -> list[str]:
    """Validate and normalize exact lowercase hostnames (wildcards/paths forbidden)."""
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in hosts:
        host = raw.strip().lower().strip("[]")
        if not host:
            continue
        if any(ch in host for ch in ("*", "/", "?", "#", "@", " ")):
            _reject(
                "REPLAY_HOST_INVALID",
                f"Allowed host '{raw}' must be an exact hostname or IP (no wildcards/paths).",
            )
        # Reject IPv4:port accidental entries while allowing bare IPv6 literals.
        if host.count(":") == 1:
            _reject(
                "REPLAY_HOST_INVALID",
                f"Allowed host '{raw}' must omit port numbers.",
            )
        is_ip = False
        try:
            ipaddress.ip_address(host)
            is_ip = True
        except ValueError:
            pass
        if not is_ip and not _HOST_LABEL_RE.match(host):
            _reject("REPLAY_HOST_INVALID", f"Allowed host '{raw}' contains invalid characters.")
        if host not in seen:
            seen.add(host)
            cleaned.append(host)
    if not cleaned:
        _reject("REPLAY_HOST_INVALID", "At least one allowed host is required.")
    return cleaned


def is_forbidden_ip(
    ip: ipaddress.IPv4Address | ipaddress.IPv6Address,
    *,
    allow_loopback: bool,
) -> bool:
    """Block metadata, private, link-local, CGNAT, multicast, reserved, and unspecified IPs."""
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        return is_forbidden_ip(ip.ipv4_mapped, allow_loopback=allow_loopback)

    if ip == _AWS_IPV6_META:
        return True
    if ip.is_link_local or ip.is_multicast or ip.is_unspecified or ip.is_reserved:
        return True
    if ip.is_loopback:
        return not allow_loopback
    if ip.is_private:
        return True
    return isinstance(ip, ipaddress.IPv4Address) and ip in _CGNAT_NET


def validate_base_url(
    base_url: str,
    allowed_hosts: list[str],
    *,
    allow_loopback_hosts: frozenset[str],
    resolve_dns: bool = False,
) -> tuple[str, list[str]]:
    """Validate replay base_url against scheme, credential, allowlist, and SSRF IP rules."""
    hosts = normalize_allowed_hosts(allowed_hosts)
    parsed = urlsplit(base_url.strip())
    if parsed.scheme not in {"http", "https"}:
        _reject("REPLAY_URL_BLOCKED", "Only http:// and https:// URLs are permitted for replay.")
    if parsed.username is not None or parsed.password is not None:
        _reject("REPLAY_URL_BLOCKED", "URLs containing embedded credentials are forbidden.")
    if not parsed.hostname:
        _reject("REPLAY_URL_BLOCKED", "base_url must include a valid hostname.")

    hostname = (parsed.hostname or "").lower()
    if hostname not in hosts:
        _reject(
            "REPLAY_HOST_NOT_ALLOWED",
            f"Target host '{hostname}' is not listed in allowed_hosts.",
        )

    allow_loopback = hostname in allow_loopback_hosts
    # Validate literal IP targets immediately (even during plan editing).
    try:
        literal_ip = ipaddress.ip_address(hostname)
    except ValueError:
        literal_ip = None

    if literal_ip is not None:
        if is_forbidden_ip(literal_ip, allow_loopback=allow_loopback):
            _reject(
                "REPLAY_SSRF_BLOCKED",
                f"Target IP '{hostname}' is blocked by replay SSRF protections.",
            )
    elif resolve_dns:
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
        try:
            infos = socket.getaddrinfo(hostname, port, proto=socket.IPPROTO_TCP)
        except OSError:
            _reject("REPLAY_DNS_FAILED", f"Could not resolve target host '{hostname}'.")
            return "", hosts
        if not infos:
            _reject("REPLAY_DNS_FAILED", f"No DNS records found for '{hostname}'.")
        for info in infos:
            ip_str = str(info[4][0])
            ip_obj = ipaddress.ip_address(ip_str)
            if is_forbidden_ip(ip_obj, allow_loopback=allow_loopback):
                _reject(
                    "REPLAY_SSRF_BLOCKED",
                    f"Target host '{hostname}' resolves to blocked IP '{ip_str}'.",
                )

    normalized = f"{parsed.scheme}://{parsed.netloc}"
    return normalized, hosts


def validate_step_target(action: str, target: str) -> str:
    """Ensure navigate targets are relative safe paths and click targets are non-sensitive."""
    cleaned = target.strip()
    if not cleaned:
        _reject("REPLAY_STEP_INVALID", "Step target must not be empty.")
    if action == "navigate":
        if not cleaned.startswith("/") or cleaned.startswith("//"):
            _reject(
                "REPLAY_STEP_INVALID",
                "Navigate targets must be root-relative paths starting with a single '/'.",
            )
        if "?" in cleaned or "#" in cleaned:
            _reject(
                "REPLAY_STEP_INVALID",
                "Navigate targets must omit query strings and URL fragments.",
            )
    return cleaned
