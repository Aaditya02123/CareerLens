"""Bound responses and keep provider errors and credentials out of API responses."""
import json
from urllib.request import Request
from app.core.outbound import open_provider
from http.client import HTTPException


class ProviderUnavailable(RuntimeError):
    pass


def post_json(url, data, headers, timeout):
    try:
        with open_provider(Request(url, data=data, headers=headers), timeout=timeout) as response:
            return json.loads(response.read(2_000_000))
    except (OSError, HTTPException, ValueError) as exc:
        raise ProviderUnavailable("Interview provider unavailable.") from exc
