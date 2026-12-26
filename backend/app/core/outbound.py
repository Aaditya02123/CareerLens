"""Never forward provider authorization or request bodies through HTTP redirects."""
from urllib.request import HTTPRedirectHandler, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def open_provider(req, timeout):
    return build_opener(NoRedirect()).open(req, timeout=timeout)


def read_text(response):
    value = response.read(4_000_001)
    if len(value) > 4_000_000:
        raise ValueError("Provider response too large.")
    return value.decode("utf-8")
