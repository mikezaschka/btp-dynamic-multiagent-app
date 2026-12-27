"""Real-backend e2e server of the team channels: the real app with three
signed-in people and a scripted model.

TEST-ONLY. Nothing under ``agents/`` or ``app.py`` imports this module, and the
MTA build leaves ``tests/`` out of the archive
(``tests/test_channels_stream_server.py`` checks both).

Locally the app knows one person (``local-dev``), so a channel can be opened but
nobody else can read it. Here **the host name says who is signed in**, because a
browser keeps the storage and the streams of two host names apart; two tabs of
one browser are two people::

    http://anna.localhost:7935/workspace/   Anna Berger, developer and admin
    http://ben.localhost:7935/workspace/    Ben Carter, basic access
    http://carla.localhost:7935/workspace/  Carla Diaz, basic access
    http://localhost:7935/                  a page with these links

(``*.localhost`` is this machine in every current browser.) The routes, the
queue, the worker, the live stream and the storage are the product's own; only
the sign-in and the model are replaced:

- every request without an ``Authorization`` header gets an unsigned token of
  the person of its host (:class:`E2EApp`), read by :class:`E2EValidator`;
- one pydantic-ai ``FunctionModel`` answers for every agent, word by word
  (:func:`answer` is its script). A message with "slowly" gets a long answer
  (to try Stop), one with "fail" a failed turn.

At start :func:`seed` makes, through the app's own routes, four agents and the
channel "Release planning" of Anna and Ben: ``Planner`` hands work with the
word "order" on to ``Order Desk``; ``Order Desk`` reads an OData service as the
signed-in person, so it asks before it runs; ``Writer`` only answers;
``ABAP Expert`` is advanced, so a channel with Ben refuses it.

Start (from the repo root)::

    .venv/bin/python tests/e2e/channels_stream_server.py

``E2E_CHANNELS_PORT`` (7935) and ``E2E_CHANNELS_DB`` (a file in the temp
directory) can be set. The file is deleted at every start and at the end. The
process ignores the developer's ``.env`` and any ``DATABASE_URL``.
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable, MutableMapping

ROOT = Path(__file__).resolve().parents[2]
HOST = "127.0.0.1"
PORT = int(os.environ.get("E2E_CHANNELS_PORT") or 7935)
BASE = f"http://localhost:{PORT}"
DB_FILE = Path(os.environ.get("E2E_CHANNELS_DB")
               or Path(tempfile.gettempdir()) / f"btp-agent-e2e-channels-{PORT}.db")
NO_SEED = ROOT / "tests" / "e2e" / "_no_channels_seed.json"  # never exists: empty registry

XSAPPNAME = "e2e"
ISSUER = "e2e-channels"
BASIC = [f"{XSAPPNAME}.user"]
FULL = [*BASIC, f"{XSAPPNAME}.developer", f"{XSAPPNAME}.admin"]
USERS = {
    "anna": ("Anna", "Berger", FULL),
    "ben": ("Ben", "Carter", BASIC),
    "carla": ("Carla", "Diaz", BASIC),
}
CHANNEL = "Release planning"
RUNTIME_ENV = {"PUBLIC_BASE_URL": BASE}
RUNTIME_UNSET = ("VCAP_SERVICES", "VCAP_APPLICATION", "AUTH_REQUIRED", "OIDC_ISSUER",
                 "CHAT_CONNECTORS", "CHAT_MEMORY", "AUTH_TOKEN_HEADER")


def configure_env(environ: MutableMapping[str, str] = os.environ) -> None:
    """The throw-away SQLite file and unreachable placeholders. Overrides, not
    defaults: a ``DATABASE_URL`` of the shell must never receive e2e writes."""
    environ.update(RUNTIME_ENV)
    environ.update({
        "DATABASE_URL": f"sqlite+aiosqlite:///{DB_FILE.as_posix()}",
        # The registry build constructs an AI Core client; nothing calls it.
        "AICORE_CLIENT_ID": "e2e",
        "AICORE_CLIENT_SECRET": "e2e",
        "AICORE_AUTH_URL": "http://127.0.0.1:9",
        "AICORE_BASE_URL": "http://127.0.0.1:9/v2",
        "AICORE_RESOURCE_GROUP": "default",
        "IDE_SEED": "false",
        "DATA_CATALOG_EMBEDDINGS": "0",
    })
    for name in RUNTIME_UNSET:
        environ.pop(name, None)


if __name__ == "__main__":
    # Before anything imports ``agents.db``, which reads DATABASE_URL at import.
    sys.path.insert(0, str(ROOT))
    configure_env()
    import dotenv

    # app.py calls load_dotenv(); a developer's .env must not reach this process.
    dotenv.load_dotenv = lambda *args, **kwargs: False

import asyncio  # noqa: E402
import re  # noqa: E402
import socket  # noqa: E402

import httpx  # noqa: E402
import jwt  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from pydantic_ai.messages import ModelResponse, TextPart, UserPromptPart  # noqa: E402
from pydantic_ai.models.function import AgentInfo, FunctionModel  # noqa: E402
from starlette.responses import HTMLResponse  # noqa: E402

from agents import auth  # noqa: E402


# ---------------------------------------------------------------------------
# Who is signed in
# ---------------------------------------------------------------------------
def principal(who: str) -> str:
    return f"{who}@example.org"


def token_for(who: str) -> str:
    """An unsigned (alg ``none``) token of one of :data:`USERS`; no secret."""
    given, family, scope = USERS[who]
    return jwt.encode({
        "iss": ISSUER, "user_uuid": principal(who), "user_name": principal(who),
        "email": principal(who), "origin": "e2e", "given_name": given,
        "family_name": family, "scope": scope}, key=None, algorithm="none")


class E2EValidator:
    """In place of ``XsuaaValidator``: reads the tokens of :func:`token_for`."""

    xsappname = XSAPPNAME

    def validate(self, token: str) -> dict[str, Any]:
        try:
            claims = jwt.decode(token, options={"verify_signature": False})
        except jwt.PyJWTError:
            raise HTTPException(status_code=401, detail="Invalid token") from None
        if claims.get("iss") != ISSUER:
            raise HTTPException(status_code=401, detail="Invalid token")
        return claims

    def has_scope(self, payload: dict[str, Any], scope: str) -> bool:
        scopes = payload.get("scope") or []
        return f"{XSAPPNAME}.{scope}" in scopes or scope in scopes


# ---------------------------------------------------------------------------
# The scripted model
# ---------------------------------------------------------------------------
ME = re.compile(r"You were mentioned as @(.+?) in a team channel")
OTHERS = re.compile(r"The other agents: (.+?)\.$", re.MULTILINE)
MESSAGE = re.compile(r"<channel-message author=\"?(.*?)\"? kind=\"\w+\">\n(.*?)\n</channel-message>",
                     re.DOTALL)
WORD_SECONDS = 0.05
SLOW_SECONDS = 0.35


def _prompt(messages: list[Any]) -> str:
    for message in reversed(messages):
        for part in getattr(message, "parts", []):
            if isinstance(part, UserPromptPart):
                content = part.content
                return content if isinstance(content, str) else "\n".join(
                    c for c in content if isinstance(c, str))
    return ""


def answer(prompt: str) -> str:
    """What the mentioned agent says to the message that mentions it."""
    me = ME.search(prompt)
    if not me:
        return "Hello from the scripted model."
    name = me.group(1)
    others = OTHERS.search(prompt)
    known = others.group(1).split(", ") if others else []
    author, text = MESSAGE.findall(prompt)[-1]
    low = text.lower()
    if "fail" in low:
        raise RuntimeError("scripted failure")
    if "slowly" in low:
        return "\n".join(f"{n}. This is point {n} of a long answer for {author}."
                         for n in range(1, 31))
    if name == "Planner" and "order" in low and "Order Desk" in known:
        return (f"Two steps, {author}:\n\n1. Read the open orders.\n2. Plan the release around "
                "them.\n\n@Order Desk please list the open orders of this week.")
    if name == "Order Desk":
        return ("These orders are open:\n\n| Order | Customer | Due |\n| --- | --- | --- |\n"
                "| 4711 | Example Ltd | Tuesday |\n| 4712 | Sample AG | Thursday |")
    return f"{name} here. You wrote **{len(text.split())} words**, {author}. What is next?"


def respond(messages: list[Any], info: AgentInfo) -> ModelResponse:
    return ModelResponse(parts=[TextPart(answer(_prompt(messages)))])


async def stream(messages: list[Any], info: AgentInfo):
    prompt = _prompt(messages)
    pause = SLOW_SECONDS if "slowly" in prompt.rsplit("<channel-message", 1)[-1].lower() \
        else WORD_SECONDS
    for word in re.findall(r"\S+\s*", answer(prompt)):
        await asyncio.sleep(pause)
        yield word


MODEL = FunctionModel(respond, stream_function=stream, model_name="scripted")


# ---------------------------------------------------------------------------
# Wiring
# ---------------------------------------------------------------------------
def install(patch: Callable[[Any, str, Any], None] = setattr) -> None:
    """Patch the validator and the model. ``patch`` is ``setattr`` in the
    server, ``monkeypatch.setattr`` in tests."""
    import agents.registry as registry_mod
    import agents.shared as shared
    import agents.webchat.run as run_mod

    patch(auth, "_validator", E2EValidator())
    patch(auth, "_validator_checked", True)
    for module in (shared, registry_mod, run_mod):
        if hasattr(module, "get_model"):
            patch(module, "get_model", lambda name=None: MODEL)
        if hasattr(module, "default_model_name"):
            patch(module, "default_model_name", lambda: "scripted")
    patch(run_mod, "available_models", lambda: ["scripted"])
    # Asks AI Core, with retries: there is none here.
    patch(shared, "_discover_deployed_models", lambda refresh=False: ["scripted"])


def _header(headers: list[tuple[bytes, bytes]], name: bytes) -> str:
    return next((v.decode("latin-1") for k, v in headers if k.lower() == name), "")


def person_of(host: str) -> str | None:
    first = host.split(":")[0].split(".")[0].lower()
    return first if first in USERS else None


def start_page() -> HTMLResponse:
    rows = "".join(
        f'<li><a href="http://{who}.localhost:{PORT}/workspace/">{given} {family}</a> '
        f'({"developer and admin" if scope is FULL else "basic access"}), '
        f'<a href="http://{who}.localhost:{PORT}/chat">classic chat</a></li>'
        for who, (given, family, scope) in USERS.items())
    return HTMLResponse("<!doctype html><title>Team channels, test setup</title>"
                        "<h1>Who are you?</h1><p>Open two of them side by side.</p>"
                        f"<ul>{rows}</ul>")


class E2EApp:
    """Gives every HTTP request the token of the person its host names; the
    bare host shows the list of people and has nobody signed in."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            headers = list(scope.get("headers") or ())
            who = person_of(_header(headers, b"host"))
            if who is None and scope["path"] == "/":
                await start_page()(scope, receive, send)
                return
            if who and not _header(headers, b"authorization"):
                scope = dict(scope)
                scope["headers"] = [*headers,
                                    (b"authorization", f"Bearer {token_for(who)}".encode())]
        await self.app(scope, receive, send)


# ---------------------------------------------------------------------------
# What is there at the start
# ---------------------------------------------------------------------------
SERVICE = {
    "name": "orders", "title": "Orders", "purpose": "Open sales orders",
    "destination": "E2E_NOWHERE", "user_context": True, "odata_version": "v2",
    "service_path": "/sap/opu/odata/sap/E2E_ORDERS_SRV", "enabled": True,
    "definition": {"entity_sets": [{
        "name": "OrderSet", "title": "Orders", "keys": [{"name": "Id"}],
        "operations": ["list"], "fields": [{"name": "Id", "selectable": True}]}]},
}


def agent_bodies() -> list[dict[str, Any]]:
    def body(name: str, description: str, **more: Any) -> dict[str, Any]:
        return {"name": name, "description": description, "instructions": f"You are {name}.",
                # One server is required; this one connects only when it is called.
                "mcp_servers": [{"url": "builtin:sapnotes", "auth_mode": "none"}], "skills": [], "enabled": True, "expose_chat": True, **more}

    orders = {"url": "builtin:odata", "auth_mode": "destination",
              "oauth": {"services": ["orders"]}}
    return [
        body("Planner", "Plans a release and asks others for what is missing."),
        body("Order Desk", "Reads open sales orders as you.", mcp_servers=[orders]),
        body("Writer", "Writes and shortens texts."),
        body("ABAP Expert", "Reads ABAP code.", tier="advanced"),
    ]


def client_of(app: Any, who: str) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                             base_url=f"http://{who}.localhost:{PORT}",
                             headers={"X-Requested-With": "XMLHttpRequest"})


async def _ok(call: Any) -> Any:
    response = await call
    if response.status_code >= 300:
        raise RuntimeError(f"seed: {response.request.url.path} answered "
                           f"{response.status_code}: {response.text}")
    return response.json()


async def seed(app: Any) -> str:
    """Agents, the three people and one channel, through the app's own routes;
    answers the channel's id. ``app`` is the :class:`E2EApp`."""
    async with client_of(app, "anna") as anna, client_of(app, "ben") as ben, \
            client_of(app, "carla") as carla:
        await _ok(anna.post("/admin/api/odata/services", json=SERVICE))
        for body in agent_bodies():
            await _ok(anna.post("/admin/api/agents", json=body))
        for person in (anna, ben, carla):  # a person can be found once they were here
            await _ok(person.get("/chat/api/me"))
        cid = (await _ok(anna.post("/chat/api/channels", json={"name": CHANNEL})))["id"]
        base = f"/chat/api/channels/{cid}"
        await _ok(anna.post(f"{base}/members", json={"principal": principal("ben")}))
        for name in ("Planner", "Order Desk", "Writer"):
            await _ok(anna.post(f"{base}/agents", json={"name": name}))
        await _ok(anna.post(f"{base}/messages", files={
            "text": (None, "Welcome. We plan the next release here.")}))
        await _ok(ben.post(f"{base}/messages", files={
            "text": (None, "Thanks. I bring the open orders.")}))
        return cid


def _remove_db() -> None:
    for suffix in ("", "-journal", "-wal", "-shm"):
        Path(f"{DB_FILE}{suffix}").unlink(missing_ok=True)


def _port_is_free() -> bool:
    with socket.socket() as probe:
        return probe.connect_ex((HOST, PORT)) != 0


def main() -> None:
    from contextlib import asynccontextmanager

    import uvicorn

    import app as app_mod  # after configure_env: agents.db reads DATABASE_URL

    if not _port_is_free():  # its database file is this one's as well
        sys.exit(f"{HOST}:{PORT} is taken: is the test setup already running?")
    _remove_db()
    install()
    app_mod.SEED_FILE = NO_SEED
    app = app_mod.app
    served = E2EApp(app)
    original = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(asgi_app):
        async with original(asgi_app) as state:
            await seed(served)
            yield state
        from agents.db import engine

        await engine.dispose()
        _remove_db()

    app.router.lifespan_context = lifespan
    print(f"pid {os.getpid()}: team channels test setup on {BASE}/ (db {DB_FILE})", flush=True)
    try:
        uvicorn.run(served, host=HOST, port=PORT, log_level="info")
    finally:
        _remove_db()


if __name__ == "__main__":
    main()
