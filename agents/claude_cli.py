"""Local Claude Code bridge. Python retains ownership of every app tool.

Each model turn is a fresh, tool-free CLI invocation with explicit history.
Structured replies become Pydantic AI tool calls; CLI sessions are not shared
between users. Text streams from StructuredOutput deltas; streamed usage is estimated by
FunctionModel. No API keys or OAuth tokens are extracted from the CLI.
"""
from __future__ import annotations

import asyncio
import copy
import json
import os
import shutil
import tempfile
from uuid import uuid4

from jsonschema import validate
from pydantic_core import from_json
from contextlib import suppress
from pydantic_ai.messages import ModelMessagesTypeAdapter, ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models.function import DeltaToolCall, FunctionModel
from pydantic_ai.usage import RequestUsage


def response_schema(tools, allow_text):
    def nested_schema(tool, index):
        schema = copy.deepcopy(tool.parameters_json_schema)
        prefix = f"#/properties/tool_calls/items/anyOf/{index}/properties/arguments"

        def relocate(value):
            if isinstance(value, dict):
                for key, item in value.items():
                    if key == "$ref" and isinstance(item, str) and item.startswith("#"):
                        value[key] = prefix + item[1:]
                    else:
                        relocate(item)
            elif isinstance(value, list):
                for item in value:
                    relocate(item)

        relocate(schema)
        return schema

    choices = [
        {"type": "object", "properties": {
            "name": {"const": tool.name}, "arguments": nested_schema(tool, index),
        }, "required": ["name", "arguments"], "additionalProperties": False}
        for index, tool in enumerate(tools)
    ]
    calls = {"type": "array", "items": {"anyOf": choices}} if choices else {
        "type": "array", "items": {}, "maxItems": 0,
    }
    if not allow_text:
        calls["minItems"] = 1
    return {"type": "object", "properties": {
        "text": {"type": "string", **({} if allow_text else {"const": ""})}, "tool_calls": calls,
    }, "required": ["text", "tool_calls"], "additionalProperties": False,
        # Pydantic AI treats text as a final answer. Never stream a preamble
        # that would end the run before its application tools execute.
        "anyOf": [{"type": "object", "properties": {"text": {"type": "string", "const": ""}}},
                  {"type": "object", "properties": {"tool_calls": {"type": "array", "items": {}, "maxItems": 0}}}],
    }


class StructuredText:
    """Decode only the top-level text string, never JSON/tool args or thinking.

    Partial parsing handles escaped quotes, newlines and split Unicode. A
    complete validated result must agree with every character already emitted.
    """
    def __init__(self):
        self.buffer = ""
        self.text = ""

    def push(self, fragment):
        self.buffer += fragment
        try:
            value = from_json(self.buffer, allow_partial="trailing-strings")
        except ValueError:
            return ""
        text = value.get("text", "") if isinstance(value, dict) else ""
        if not isinstance(text, str) or not text.startswith(self.text):
            raise RuntimeError("Claude Code changed its streamed text.")
        delta = text[len(self.text):]
        self.text = text
        return delta


async def invoke_cli(prompt: str, schema: dict, model: str, on_text=None) -> dict:
    binary = shutil.which(os.environ.get("CLAUDE_CODE_BIN", "claude"))
    if not binary:
        raise RuntimeError("Claude Code CLI not found. Install it and run `claude auth login`.")
    # Retain HOME/keychain access for the existing subscription login. Do not
    # inherit API-key or alternate-provider overrides from the server process.
    env = {k: v for k, v in os.environ.items() if not (
        k.startswith(("ANTHROPIC_", "CLAUDE_CODE_USE_"))
        or k in {"CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_API_KEY", "CLAUDE_CODE_BARE"}
    )}
    # Claude's tool schema accepts unions inside properties, not at the root.
    # Enforce our text/tool mutual exclusion locally after the CLI completes.
    cli_schema = {key: value for key, value in schema.items() if key != "anyOf"}
    args = [binary, "-p", "--safe-mode", "--tools", "", "--strict-mcp-config",
            "--mcp-config", '{"mcpServers":{}}', "--no-session-persistence",
            "--output-format", "json", "--model", model,
            "--json-schema", json.dumps(cli_schema),
            "--system-prompt", "You are the model for an external agent application. "
            "Follow its supplied instructions and conversation. Return the requested JSON. "
            "Request application tools through tool_calls; never invent tool results. "
            "After tool results arrive, continue the conversation. "
            "Use an empty tool_calls array for a final text answer. "
            "When requesting tools, text must be empty."]
    if on_text is not None:
        args[args.index("--output-format") + 1] = "stream-json"
        args += ["--verbose", "--include-partial-messages"]
    with tempfile.TemporaryDirectory(prefix="multiagent-claude-") as cwd:
        process = await asyncio.create_subprocess_exec(
            *args, cwd=cwd, env=env, stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, limit=16 * 1024 * 1024,
        )
        stderr_task = None
        try:
            if on_text is None:
                stdout, stderr = await asyncio.wait_for(
                    process.communicate(prompt.encode()),
                    timeout=float(os.environ.get("CLAUDE_CODE_TIMEOUT", "180")),
                )
            else:
                async def drain_errors():
                    # Drain concurrently, retaining only bounded diagnostics.
                    retained = b""
                    while chunk := await process.stderr.read(8192):
                        retained = (retained + chunk)[:1000]
                    return retained

                stderr_task = asyncio.create_task(drain_errors())
                result = None
                decoder = StructuredText()
                structured_index = None
                async with asyncio.timeout(float(os.environ.get("CLAUDE_CODE_TIMEOUT", "180"))):
                    process.stdin.write(prompt.encode())
                    await process.stdin.drain()
                    process.stdin.close()
                    async for line in process.stdout:
                        item = json.loads(line)
                        if item.get("type") == "result":
                            result = item
                        event = item.get("event") if item.get("type") == "stream_event" else None
                        if not isinstance(event, dict):
                            continue
                        if event.get("type") == "content_block_start":
                            block = event.get("content_block", {})
                            if block.get("type") == "tool_use" and block.get("name") == "StructuredOutput":
                                if structured_index is not None:
                                    raise RuntimeError("Claude Code retried its structured response.")
                                structured_index = event.get("index")
                        if (structured_index is not None and event.get("index") == structured_index
                                and event.get("type") == "content_block_delta"):
                            delta = event.get("delta", {})
                            if delta.get("type") == "input_json_delta":
                                text = decoder.push(delta.get("partial_json", ""))
                                if text:
                                    on_text(text)
                    await process.wait()
                    stderr = await stderr_task
                if result is None:
                    raise RuntimeError("Claude Code ended without a result.")
                final = result.get("structured_output", {}).get("text", "")
                if not final.startswith(decoder.text):
                    raise RuntimeError("Claude Code's result differs from its streamed text.")
                # Older CLIs may only expose the final structured result.
                # Emit any suffix once, without duplicating streamed text.
                stdout = json.dumps(result).encode()
        except BaseException:
            if process.returncode is None:
                process.kill()
            await process.wait()
            raise
        finally:
            if stderr_task and not stderr_task.done():
                stderr_task.cancel()
                with suppress(asyncio.CancelledError):
                    await stderr_task
    if process.returncode:
        from agents.errors import mask_text
        detail = mask_text(stderr.decode(errors="replace")[:1000])
        if not detail:
            try:
                failed = json.loads(stdout)
                detail = mask_text(str(failed.get("result") or failed.get("errors") or failed.get("subtype") or "CLI reported failure")[:1000])
            except (ValueError, UnboundLocalError):
                detail = "CLI reported failure"
        raise RuntimeError(f"Claude Code failed (exit {process.returncode}): {detail}")
    try:
        result = json.loads(stdout)
        if result.get("is_error") or result.get("subtype") != "success":
            raise ValueError("CLI reported failure")
        validate(result["structured_output"], schema)
        return result
    except (ValueError, KeyError) as exc:
        raise RuntimeError("Claude Code did not return a successful structured response.") from exc


def make_model(name: str) -> FunctionModel:
    model = name.removeprefix("claude-code:")

    async def request(messages, info, on_text=None):
        tools = [*info.function_tools, *info.output_tools]
        # Reject binary/image inputs explicitly: this text bridge must not
        # silently turn image bytes into prose or claim to have inspected them.
        for message in messages:
            for part in message.parts:
                if part.part_kind == "user-prompt" and not isinstance(part.content, str):
                    if any(not isinstance(item, str) for item in part.content):
                        raise ValueError("Claude Code provider supports text inputs only; "
                                         "extract attachment text before sending it.")
        prompt = json.dumps({
            "instructions": info.instructions,
            "tools": [{"name": t.name, "description": t.description,
                       "parameters": t.parameters_json_schema} for t in tools],
            "conversation": json.loads(ModelMessagesTypeAdapter.dump_json(messages)),
            "allow_text_output": info.allow_text_output,
        })
        if on_text is None:
            result = await invoke_cli(prompt, response_schema(tools, info.allow_text_output), model)
        else:
            result = await invoke_cli(prompt, response_schema(tools, info.allow_text_output), model,
                                      on_text=on_text if info.allow_text_output else lambda _: None)
        output = result["structured_output"]
        parts = [TextPart(output["text"])] if output["text"] and info.allow_text_output else []
        parts.extend(ToolCallPart(c["name"], c["arguments"], tool_call_id=uuid4().hex)
                     for c in output["tool_calls"])
        if not parts:
            raise RuntimeError("Claude Code returned neither text nor a tool call.")
        usage = result.get("usage", {})
        return ModelResponse(parts, usage=RequestUsage(
            input_tokens=usage.get("input_tokens", 0),
            output_tokens=usage.get("output_tokens", 0),
            cache_read_tokens=usage.get("cache_read_input_tokens", 0),
            cache_write_tokens=usage.get("cache_creation_input_tokens", 0),
        ))

    async def stream(messages, info):
        queue = asyncio.Queue()
        emitted = ""

        async def produce():
            try:
                return await request(messages, info, queue.put_nowait)
            finally:
                queue.put_nowait(None)

        task = asyncio.create_task(produce())
        try:
            while (delta := await queue.get()) is not None:
                emitted += delta
                yield delta
            response = await task
            for index, part in enumerate(response.parts):
                if isinstance(part, TextPart):
                    if not part.content.startswith(emitted):
                        raise RuntimeError("Claude Code's final text differs from its stream.")
                    if suffix := part.content[len(emitted):]:
                        yield suffix
                else:
                    # Tools execute only after the entire response validates.
                    yield {index: DeltaToolCall(name=part.tool_name,
                           json_args=part.args_as_json_str(), tool_call_id=part.tool_call_id)}
        finally:
            if not task.done():
                task.cancel()
            with suppress(asyncio.CancelledError):
                await task

    return FunctionModel(request, stream_function=stream, model_name=f"claude-code:{model}")
