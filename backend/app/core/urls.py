from ipaddress import ip_address
from urllib.parse import urlsplit


def public_link(value: str) -> bool:
    """Validate browser links only. Server requests must use fixed provider hosts."""
    if not value or len(value) > 2048 or "\\" in value or any(c.isspace() or not c.isprintable() for c in value):
        return False
    try:
        url = urlsplit(value)
        host = (url.hostname or "").rstrip(".").lower()
        if (url.scheme not in {"http", "https"} or url.username is not None
                or url.port not in {None, 80, 443} or "%" in host or not host):
            return False
        try:
            return ip_address(host).is_global
        except ValueError:
            return "." in host and not host.endswith((".localhost", ".local", ".internal")) and host.rsplit(".", 1)[1].isalpha()
    except ValueError:
        return False
