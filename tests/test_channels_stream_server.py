"""The two-person test setup of the team channels
(``tests/e2e/channels_stream_server.py``): it is test-only, and its people,
agents and scripted model run the real channel routes, queue and worker.

Run:  .venv/bin/python -m pytest tests/test_channels_stream_server.py -q
"""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path
from typing import Any

import httpx
import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests" / "e2e"))
import channels_stream_server as server  # noqa: E402

from agents.db import (  # noqa: E402
    AgentConfig,
    ChatChannelAgent,
    ChatChannelInvite,
    ChatChannelMember,
    ChatChannelMention,
    ChatConversation,
    ChatKnownUser,
    ChatMessage,
    ODataService,
    SessionLocal,
    init_db,
)
from agents.registry import registry  # noqa: E402
from agents.webchat import channel_runner, run  # noqa: E402

pytestmark = pytest.mark.usefixtures("real_agents_and_mcp")

TABLES = (ChatChannelMention, ChatChannelInvite, ChatChannelAgent, ChatChannelMember,
          ChatKnownUser, ChatMessage, ChatConversation, AgentConfig, ODataService)
OPEN = {"queued", "running"}


async def _wipe() -> None:
    async with SessionLocal() as db:
        for model in TABLES:
            await db.execute(model.__table__.delete())
        await db.commit()


@pytest.fixture
async def world(monkeypatch: Any) -> Any:
    import app as app_module

    for name, value in server.RUNTIME_ENV.items():
        monkeypatch.setenv(name, value)
    for name in server.RUNTIME_UNSET:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(server, "WORD_SECONDS", 0)
    server.install(patch=monkeypatch.setattr)
    await init_db()
    await _wipe()
    saved = registry._build
    asgi = server.E2EApp(app_module.app)
    cid = await server.seed(asgi)
    await registry.reload()  # conftest.py keeps a save from doing it
    async with server.client_of(asgi, "anna") as anna, server.client_of(asgi, "ben") as ben, \
            server.client_of(asgi, "carla") as carla:
        yield anna, ben, carla, f"/chat/api/channels/{cid}"
    await channel_runner.stop()
    await run.cancel_all_chat_runs()
    registry._build = saved
    await _wipe()


async def _post(client: httpx.AsyncClient, base: str, text: str) -> dict[str, Any]:
    r = await client.post(f"{base}/messages", files={"text": (None, text)})
    assert r.status_code == 201, r.text
    return r.json()


async def _settled(client: httpx.AsyncClient, base: str, count: int = 1) -> list[dict[str, Any]]:
    """The mentions once there are ``count`` (a hand-off is stored after the
    answer that made it) and none of them is queued or running."""
    for _ in range(200):
        mentions = (await client.get(f"{base}/mentions")).json()
        if len(mentions) >= count and not any(m["status"] in OPEN for m in mentions):
            return mentions
        await asyncio.sleep(0.05)
    raise AssertionError(f"still open: {mentions}")


async def test_two_people_a_hand_off_and_a_confirmation(world: Any) -> None:
    anna, ben, carla, base = world
    (listed,) = (await ben.get("/chat/api/channels")).json()
    assert (listed["name"], listed["role"], listed["members"]) == (server.CHANNEL, "member", 2)
    assert (await carla.get(base)).status_code == 404

    await _post(ben, base, "@Planner plan the release around the order backlog")
    planner, desk = await _settled(anna, base, 2)
    assert (planner["agent"], planner["status"]) == ("Planner", "done")
    assert (desk["agent"], desk["status"], desk["handed_off_by"]) == (
        "Order Desk", "awaiting_confirm", "Planner")
    assert desk["requested_by"] == server.principal("ben")

    url = f"{base}/mentions/{desk['id']}/confirm"
    assert (await anna.post(url, json={"run": True})).status_code == 404  # not hers to give
    assert (await ben.post(url, json={"run": True})).status_code == 200
    assert (await _settled(anna, base))[-1]["status"] == "done"
    last = (await anna.get(f"{base}/messages")).json()[-1]
    assert last["author_kind"] == "agent" and "4711" in last["content"]


async def test_failure_and_the_advanced_agent(world: Any) -> None:
    anna, _ben, _carla, base = world
    await _post(anna, base, "@Writer hello")
    (hello,) = await _settled(anna, base)
    assert (hello["status"], hello["error"]) == ("done", None)
    await _post(anna, base, "@Writer fail please")
    assert (await _settled(anna, base, 2))[-1]["status"] == "failed"
    r = await anna.post(f"{base}/agents", json={"name": "ABAP Expert"})
    assert r.status_code == 422 and "advanced" in r.json()["detail"]


def test_who_is_signed_in_follows_the_host() -> None:
    assert server.person_of("anna.localhost:7935") == "anna"
    assert server.person_of("localhost:7935") is None


def test_server_is_test_only() -> None:
    for path in [ROOT / "app.py", *(ROOT / "agents").rglob("*.py")]:
        assert "channels_stream_server" not in path.read_text(encoding="utf-8"), path
    mta = yaml.safe_load((ROOT / "mta.yaml").read_text(encoding="utf-8"))
    (module,) = [m for m in mta["modules"] if m.get("path") == "." and m["type"] == "python"]
    ignored = module["build-parameters"]["ignore"]
    assert any(str(item).rstrip("/") == "tests" for item in ignored)
