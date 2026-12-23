"""A scripted model for the example workflows: free, quick, the same answer every time. It understands nothing.

It knows the tasks of the examples by a few words of their text and does what they ask with the tools
it is offered. Everything else is answered by the stand-in of deploy/local/test/fake_model.py.
"""
import json
import re
import sys
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "deploy" / "local" / "test"))
import fake_model as stand_in  # noqa: E402  (this file is __main__, so the name is free)

plain = stand_in.decide


def call(name, **arguments):
    return {"tool": name, "arguments": json.dumps(arguments)}


def scripted(body):
    messages = body.get("messages") or []
    offered = {t["function"]["name"]: t["function"] for t in body.get("tools") or [] if t.get("type") == "function"}
    users = [stand_in._text_of(m) for m in messages if m.get("role") == "user"]
    task = users[-1] if users else ""
    since = max((i for i, m in enumerate(messages) if m.get("role") == "user"), default=-1)
    results = [stand_in._text_of(m) for m in messages[since + 1:] if m.get("role") == "tool"]
    tool = lambda end: next((n for n in offered if n == end or n.endswith("_" + end)), None)  # noqa: E731
    final, run, ask = tool("final_result"), tool("execute_operation"), tool("run_query")
    invoice = re.search(r"\b5\d{9}\b", task)

    if final and '"invoices"' in task:
        found = json.loads(task[task.index('{\n  "count"'):task.rindex("}") + 1])["invoices"]
        items = []
        for v in found:
            off = v["orderedAmount"] is None or abs(v["amount"] / v["orderedAmount"] - 1) > 0.05
            items.append({"id": v["invoice"], "title": f"{v['supplierName']}, {v['amount']:.2f} {v['currency']}", "branches": ["blocked" if v["supplierBlocked"] else "difference" if off else "clean"],
                          "text": f"Invoice {v['invoice']} of supplier {v['supplier']} {v['supplierName']}: {v['amount']} EUR, order {v['order']} over {v['orderedAmount']} EUR."})
        return call(final, response=items)
    if final and run:
        if not results:
            return call(run, service="purchasing", target="Suppliers", operation="list", filter="blocked eq false and rating le 3", top=20)
        rows = json.loads(results[-1]).get("items", [])
        return call(final, response=[{"id": r["ID"], "title": r["name"], "branches": ["rating"], "text": f"Supplier {r['ID']} {r['name']}, rating {r['rating']}, certificate until {r['certificateUntil']}."} for r in rows])
    for words, operation, extra in (("Release this invoice in SAP", "releaseInvoice", {}), ("Release it in SAP", "releaseInvoice", {}), ("Block this invoice", "blockInvoice", {"reason": "The supplier is blocked."})):
        if words in task and run and invoice:
            if not results:
                return call(run, service="purchasing", target=operation, operation="call", params={"invoice": invoice[0], **extra})
            return {"text": f"{operation} of invoice {invoice[0]}: {'refused, ' + results[-1][:200] if 'error' in results[-1] else 'done'}."}
    if "JSON list only" in task and ask:
        if len(results) < 2:
            year = re.findall(r"\b20\d\d\b", task)[-1:] or ["2026"]
            return call(ask, query="plan-actual", measures=[["ACTUAL"], ["PLAN"]][len(results)][:], group_by=["COSTCENTER"], variables={"P_YEAR": year[0]})
        tables = [json.loads(r) for r in results[:2]]
        if any("error" in t for t in tables):
            return {"text": results[-1][:400]}
        at = lambda t, column: t["columns"].index(column)  # noqa: E731
        plan = {r[0]: r[at(tables[1], "PLAN")] for r in tables[1]["rows"]}
        return {"text": json.dumps([{"center": r[at(tables[0], "COSTCENTER.text")], "actual": r[at(tables[0], "ACTUAL")], "plan": plan[r[0]]} for r in tables[0]["rows"]])}
    if task.startswith("## Your task"):
        given = " ".join(re.findall(r"=====BEGIN EXTERNAL CONTENT=====\n(.*?)\n=====END", task, re.S))
        return {"text": "Scripted answer. " + given[:1200]}
    return None


stand_in.decide = lambda body: scripted(body) or plain(body)

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), stand_in.Handler).serve_forever()
