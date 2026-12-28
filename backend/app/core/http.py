"""Bound request bodies before JSON and multipart parsing, including chunked uploads."""
from fastapi import HTTPException
from fastapi.responses import JSONResponse


class RequestLimits:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope["path"].rstrip("/")
        limit = (3 if path.endswith('/campaigns/analyze') else 11 if path == "/resume" or path.endswith("/versions") else 13 if path.endswith("/answers/audio") else 1) * 1024**2
        consumed = 0
        try:
            length = int(dict(scope["headers"]).get(b"content-length", b"0"))
        except ValueError:
            length = -1
        if not 0 <= length <= limit:
            return await JSONResponse({"detail": "Invalid or oversized request."}, 413)(scope, receive, send)

        async def bounded():
            nonlocal consumed
            message = await receive()
            consumed += len(message.get("body", b""))
            if consumed > limit:
                raise HTTPException(413, "Request too large.")
            return message

        async def secure(message):
            if message["type"] == "http.response.start":
                message["headers"].extend([(b"cache-control", b"no-store"),
                                           (b"x-content-type-options", b"nosniff")])
            await send(message)

        await self.app(scope, bounded, secure)


async def invalid_request(request, exc):
    # Pydantic errors may include credentials, raw documents and exception objects.
    return JSONResponse({"detail": "Invalid request. Check the submitted fields."}, 422)


async def internal_error(request, exc):
    return JSONResponse({"detail": "The request could not be completed."}, 500)
