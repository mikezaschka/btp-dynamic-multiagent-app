"""Calls the running mock with the application's own tools (mock/start.sh must be running): reads, writes, queries, tools.

    .venv/bin/python mock/check.py
"""
import asyncio
import os
import sys
from pathlib import Path
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent), str(HERE.parent / "tests")]
os.environ.update({"MOCK_URL": os.environ.get("MOCK_URL", "http://127.0.0.1:8465"), "LOCAL_DESTINATIONS_FILE": str(HERE / "destinations.json"),
                   "DATABASE_URL": f"sqlite+aiosqlite:///{HERE / 'mock.db'}"})

from odata_helpers import UnrecordedWritesForTests  # noqa: E402

from agents import db  # noqa: E402
from agents.ina.tools import ina_toolset  # noqa: E402
from agents.odata.tools import odata_toolset  # noqa: E402
from agents.shared import create_mcp_server  # noqa: E402

failed = 0


def check(name, ok, got=""):
    global failed
    failed += not ok
    print("PASS" if ok else "FAIL", name, "" if ok else str(got)[:500])


async def main():
    async with db.SessionLocal() as session:
        services = {s.name: s.to_export() for s in await db.list_odata_services(session)}
        queries = {q.name: q.to_export() for q in await db.list_ina_queries(session)}
    ctx = SimpleNamespace(run_id="mock-check", deps=None)

    sap = odata_toolset({"services": ["finance", "purchasing"], "allow_write": True}, auth_mode="destination", services=services, agent_name="check", recorder=UnrecordedWritesForTests())

    async def odata(service, target, operation, **more):
        return await sap.tools["execute_operation"].function(ctx, service=service, target=target, operation=operation, **more)

    found = await odata("finance", "Postings", "list", select=["ID", "amount"], filter="month ge '202601' and account eq '480000'", top=3)
    check("OData V2 with a filter", len(found.get("items", [])) == 3, found)
    found = await odata("purchasing", "Invoices", "list", filter="status eq 'PAID'", top=2)
    check("OData V4 with a filter", len(found.get("items", [])) == 2, found)
    found = await odata("finance", "remainingBudget", "call", params={"costCenter": "4711"})
    check("function (V2)", "error" not in found, found)
    supplier = await odata("purchasing", "Suppliers", "get", key={"ID": "1010"})
    changed = await odata("purchasing", "Suppliers", "update", key={"ID": "1010"}, body={"note": "Checked"}, etag=supplier.get("etag"))
    check("update with CSRF token and ETag", "error" not in changed, (supplier, changed))
    refused = await odata("purchasing", "releaseInvoice", "call", params={"invoice": "5100000001"})
    check("an action SAP refuses", "error" in refused and "cannot be released" in str(refused), refused)

    ina = ina_toolset({"queries": list(queries)}, auth_mode="destination", queries=queries)

    async def query(name, **more):
        return await ina.tools["run_query"].function(name, **more)

    year = str(__import__("datetime").date.today().year)
    top = await query("plan-actual", measures=["VARIANCE"], group_by=["COSTCENTER"], variables={"P_YEAR": year}, order=[{"by": "VARIANCE", "direction": "desc"}], top=2)
    check("query with variable, order and top", "IT" in top.get("rows", [[]])[0] and top.get("truncated") is True, top)
    some = await query("plan-actual", measures=["ACTUAL"], group_by=["COSTCENTER", "MONTH"], variables={"P_YEAR": year}, filters=[{"dimension": "REGION", "operator": "=", "value": "NORTH"}, {"dimension": "MONTH", "operator": "between", "value": [f"{year}01", f"{year}02"]}])
    check("query with filters", some.get("row_count") == 4, some)
    none = await query("purchase-spend", measures=["INVOICED"], group_by=["COSTCENTER"])
    check("the member that is not assigned", none.get("not_assigned") == {"COSTCENTER": 1}, none)
    check("a missing mandatory variable", (await query("plan-actual", measures=["ACTUAL"], group_by=[])).get("error", {}).get("code") == "variable_required")

    async with create_mcp_server("mock", "https://mock.example/mcp", "destination", oauth={"destination": "MOCK_MCP"}) as mcp:
        check("tools over MCP", len(await mcp.list_tools()) == 4 and "340" in str(await mcp.direct_call_tool("get_stock", {"material": "MAT-100"})))
    sys.exit(bool(failed))


asyncio.run(main())
