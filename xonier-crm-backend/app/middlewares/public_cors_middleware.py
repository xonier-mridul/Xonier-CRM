class PublicApiCORSMiddleware:
    """Lets customer websites call /api/public/* from any origin (no cookies/credentials involved).

    The global CORS policy only allows the CRM's own origins, so public endpoints are handled
    here instead. Per-company origin allow-lists are enforced inside the endpoint itself.
    """

    PREFIX = "/api/public/"
    HEADERS = [
        (b"access-control-allow-origin", b"*"),
        (b"access-control-allow-methods", b"GET, POST, OPTIONS"),
        (b"access-control-allow-headers", b"content-type, x-api-key"),
        (b"access-control-max-age", b"86400"),
    ]

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or not (scope["path"] + "/").startswith(self.PREFIX):
            await self.app(scope, receive, send)
            return

        if scope["method"] == "OPTIONS":
            await send({"type": "http.response.start", "status": 204, "headers": self.HEADERS})
            await send({"type": "http.response.body", "body": b""})
            return

        async def send_with_cors(message):
            if message["type"] == "http.response.start":
                headers = [h for h in message.get("headers", []) if h[0].lower() != b"access-control-allow-origin"]
                headers.append((b"access-control-allow-origin", b"*"))
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, send_with_cors)
