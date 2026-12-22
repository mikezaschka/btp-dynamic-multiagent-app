"""The CLI bridge preserves app tool execution and never invents results."""
import asyncio
import importlib.util
import json

import pytest
from pydantic_ai import Agent
from pydantic_ai.messages import BinaryContent

from agents import claude_cli, shared

# Other suites replace Agent.__init__ for the whole run.
pytestmark = pytest.mark.usefixtures("real_agents_and_mcp")


def test_nested_tool_references_are_relocated():
    from jsonschema import validate
    from pydantic_ai.tools import ToolDefinition

    tool = ToolDefinition(name="sheet", parameters_json_schema={
        "type": "object", "properties": {"sheet": {"$ref": "#/$defs/Sheet"}},
        "$defs": {"Sheet": {"type": "object", "properties": {"name": {"type": "string"}},
                             "required": ["name"]}},
    })
    schema = claude_cli.response_schema([tool], True)
    validate({"text": "", "tool_calls": [{"name": "sheet", "arguments": {
        "sheet": {"name": "test"}}}]}, schema)
    assert tool.parameters_json_schema["properties"]["sheet"]["$ref"] == "#/$defs/Sheet"


@pytest.mark.asyncio
@pytest.mark.parametrize("stream", [False, True])
async def test_tool_round_trip(monkeypatch, stream):
    prompts = []

    async def invoke(prompt, schema, model, on_text=None):
        prompts.append(json.loads(prompt))
        if len(prompts) == 1:
            output = {"text": "", "tool_calls": [{"name": "lookup", "arguments": {"key": 7}}]}
        else:
            assert "answer-7" in prompt
            output = {"text": "answer-7", "tool_calls": []}
        if on_text and output["text"]:
            on_text("answer-")
            on_text("7")
        return {"structured_output": output, "usage": {"output_tokens": 3}}

    monkeypatch.setattr(claude_cli, "invoke_cli", invoke)
    agent = Agent(claude_cli.make_model("claude-code:sonnet"))
    called = []

    @agent.tool_plain
    def lookup(key: int) -> str:
        called.append(key)
        return f"answer-{key}"

    if stream:
        async with agent.run_stream("Find 7") as result:
            assert await result.get_output() == "answer-7"
    else:
        assert (await agent.run("Find 7")).output == "answer-7"
    assert called == [7]
    assert len(prompts) == 2


def test_provider_bypasses_ai_core(monkeypatch):
    # A copy of the module: other suites replace ``shared.get_model`` for the whole run.
    spec = importlib.util.spec_from_file_location("shared_for_claude_cli", shared.__file__)
    own = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(own)
    monkeypatch.setenv("MODEL_PROVIDER", "claude-code")
    monkeypatch.setenv("CLAUDE_CODE_MODEL", "sonnet")
    monkeypatch.setenv("CLAUDE_CODE_MODELS", "sonnet,opus")
    monkeypatch.setattr(own, "_discover_deployed_models", lambda: pytest.fail("AI Core called"))
    assert own.available_models() == ["claude-code:sonnet", "claude-code:opus"]
    assert own.get_model("gpt-4o").model_name == "claude-code:sonnet"


@pytest.mark.asyncio
async def test_binary_input_is_explicitly_rejected():
    agent = Agent(claude_cli.make_model("claude-code:sonnet"))
    with pytest.raises(ValueError, match="text inputs only"):
        await agent.run([BinaryContent(b"image", media_type="image/png")])


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", [TimeoutError, asyncio.CancelledError])
async def test_cancellation_reaps_cli(monkeypatch, failure):
    class Process:
        returncode = None
        killed = False
        waited = False

        async def communicate(self, data):
            raise failure()

        def kill(self):
            self.killed = True

        async def wait(self):
            self.waited = True

    process = Process()

    async def spawn(*args, **kwargs):
        assert "--safe-mode" in args
        assert args[args.index("--tools") + 1] == ""
        assert "--bare" not in args
        return process

    monkeypatch.setattr(claude_cli.shutil, "which", lambda _: "/bin/claude")
    monkeypatch.setattr(claude_cli.asyncio, "create_subprocess_exec", spawn)
    with pytest.raises(failure):
        await claude_cli.invoke_cli("hello", {}, "sonnet")
    assert process.killed and process.waited


def test_partial_structured_text_never_leaks_tool_args():
    parser = claude_cli.StructuredText()
    text = 'Hello "world"\n😀 café'
    payload = json.dumps({"text": text, "tool_calls": [{"name": "secret", "arguments": {"text": "not public"}}]})
    output = ''.join(parser.push(char) for char in payload)
    assert output == text


@pytest.mark.asyncio
async def test_stream_delivers_before_cli_finishes(monkeypatch):
    release = asyncio.Event()
    async def invoke(prompt, schema, model, on_text=None):
        on_text('First ')
        await release.wait()
        on_text('second')
        return {"structured_output": {"text": "First second", "tool_calls": []}}
    monkeypatch.setattr(claude_cli, "invoke_cli", invoke)
    agent = Agent(claude_cli.make_model("claude-code:sonnet"))
    async with agent.run_stream('Hello') as result:
        async for delta in result.stream_text(delta=True, debounce_by=None):
            if delta == 'First ':
                assert not release.is_set()
                release.set()
        assert await result.get_output() == 'First second'


@pytest.mark.asyncio
async def test_cli_partial_protocol_and_process_cleanup(monkeypatch):
    class Input:
        def write(self, data): pass
        async def drain(self): pass
        def close(self): pass

    class Process:
        returncode = None
        killed = False
        waited = False
        stdin = Input()
        stdout = asyncio.StreamReader()
        stderr = asyncio.StreamReader()
        def kill(self):
            self.killed = True
            self.stderr.feed_eof()
        async def wait(self):
            self.waited = True
            self.returncode = -9 if self.killed else 0

    process = Process()
    async def spawn(*args, **kwargs):
        assert '--include-partial-messages' in args
        assert args[args.index('--output-format') + 1] == 'stream-json'
        assert args[args.index('--tools') + 1] == ''
        return process
    monkeypatch.setattr(claude_cli.shutil, 'which', lambda _: '/bin/claude')
    monkeypatch.setattr(claude_cli.asyncio, 'create_subprocess_exec', spawn)
    def event(value):
        process.stdout.feed_data((json.dumps({'type': 'stream_event', 'event': value}) + '\n').encode())
    event({'type': 'content_block_delta', 'index': 0, 'delta': {'type': 'text_delta', 'text': 'private preamble'}})
    event({'type': 'content_block_start', 'index': 1, 'content_block': {'type': 'tool_use', 'name': 'StructuredOutput'}})
    event({'type': 'content_block_delta', 'index': 1, 'delta': {'type': 'input_json_delta', 'partial_json': '{"text":"Hello'}})
    received = []
    delivered = asyncio.Event()
    def text(value):
        received.append(value)
        delivered.set()
    task = asyncio.create_task(claude_cli.invoke_cli('prompt', {}, 'sonnet', on_text=text))
    await asyncio.wait_for(delivered.wait(), 1)
    assert received == ['Hello']
    assert not task.done()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert process.killed and process.waited


def test_tool_request_cannot_also_claim_a_final_text_answer():
    from jsonschema import ValidationError, validate
    from pydantic_ai.tools import ToolDefinition
    schema = claude_cli.response_schema([ToolDefinition(name='lookup', parameters_json_schema={'type': 'object'})], True)
    with pytest.raises(ValidationError):
        validate({'text': 'Already done', 'tool_calls': [{'name': 'lookup', 'arguments': {}}]}, schema)
