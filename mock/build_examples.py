"""Writes examples/bundle.json: the example skills, agents and workflows. Run it after a change here."""
import json
from pathlib import Path

MCP = {"url": "https://mock.example/mcp", "auth_mode": "destination", "oauth": {"destination": "MOCK_MCP"}}


def odata(*services, write=False):
    return {"url": "builtin:odata", "auth_mode": "destination", "oauth": {"services": list(services), "allow_write": write}}


INA = {"url": "builtin:ina", "auth_mode": "destination", "oauth": {"queries": ["plan-actual", "purchase-spend"]}}


def agent(name, description, instructions, servers=(), **more):
    return {"name": name, "description": description, "instructions": instructions, "mcp_servers": list(servers), "enabled": True, "expose_chat": True, **more}


def ask(position, agent_name, instructions, branch=None, **more):
    return {"position": position, "branch_key": branch, "kind": "agent", "agent_name": agent_name, "instructions": instructions, **more}


def step(position, kind, config, branch=None):
    return {"position": position, "branch_key": branch, "kind": kind, "config": config}


SKILLS = [
    {"name": "invoice-check", "description": "How a supplier invoice is checked against its order.", "content": """# Checking an invoice

1. Compare the amount with the amount of the purchase order.
2. A difference of up to 5 percent is fine. More needs a person.
3. An invoice without an order needs a person.
4. An invoice of a blocked supplier is blocked, whatever its amount.

Always name the invoice, the supplier and both amounts."""},
    {"name": "cost-analysis", "description": "How a cost report is built and what belongs into it.", "content": """# Cost report

- Start with the total: actual, plan and the difference in percent.
- Then the three largest differences, with cost centre and account.
- Use the analytical query for totals and the postings only for single documents.
- Say which period the figures cover."""},
]

AGENTS = [
    agent("finance-analyst", "Answers questions about costs, budgets and plan against actual.", """You answer questions about costs and budgets.

- Totals and comparisons come from the analytical queries. `plan-actual` needs a year.
- Single documents come from the OData service `finance`.
- Always say the period and the source of a figure. Never estimate a figure.""", [odata("finance"), INA], skills=["cost-analysis"]),
    agent("purchasing-assistant", "Looks up suppliers, orders and invoices, and releases or blocks invoices.", """You help the purchasing department with suppliers, purchase orders and invoices.

- Look a record up before you change it.
- Release or block an invoice only when you were asked to, and name it in your answer.
- Report a refusal of SAP in its own words.""", [odata("purchasing", write=True), MCP], skills=["invoice-check"]),
    agent("invoice-checker", "Checks new supplier invoices against their orders. Reads only.", """You check supplier invoices. Load the skill `invoice-check` and follow it. You never change anything.""",
          [odata("purchasing"), MCP], skills=["invoice-check"], expose_chat=False),
    agent("supplier-reviewer", "Reviews suppliers: certificate, rating and open orders. Reads only.", """You review suppliers with the OData service `purchasing` and the company policies. You never change anything. Keep every review to a few lines.""",
          [odata("purchasing"), MCP]),
    agent("report-writer", "Turns findings into a short report.", """You write short reports in plain language from what you are given. Start with the result, then the details as a list. Add nothing that is not in the text.""", [MCP], expose_chat=False),
    agent("connection-trouble", "Has data sources that do not work, to see what errors look like.", """You read the finance services you have. When one cannot be read, say which one and why.""", [odata("finance-wrong-login", "finance-offline")]),
    agent("month-end-deep", "Works on larger finance questions with a plan and sub-agents.", """You work on larger questions about costs and purchasing. Make a plan first, hand parts of it to sub-agents and put the results together.""",
          [odata("finance", "purchasing"), INA], skills=["cost-analysis"], peers=["supplier-reviewer"], deep={"enabled": True}, tier="advanced"),
]

WORKFLOWS = [
    {
        "name": "Invoice check", "description": "Checks every new invoice. What fits is released, a difference waits for an approval, a blocked supplier is blocked.",
        "api_slug": "invoice-check", "max_parallel_items": 2, "skip_seen_items": False, "run_timeout_seconds": 1800, "on_unknown_branch": "fail",
        "branches": [
            {"key": "clean", "position": 1, "description": "The amount fits the purchase order and the supplier is not blocked."},
            {"key": "difference", "position": 2, "description": "The amount differs by more than 5 percent, or there is no purchase order."},
            {"key": "blocked", "position": 3, "description": "The supplier is blocked."},
        ],
        "steps": [
            step(1, "http", {"destination": "MOCK_REST", "method": "GET", "path": "/invoices/new"}),
            step(2, "condition", {"rules": [{"when": {"source": "json", "field": "count", "op": "equals", "value": "0"}, "then": {"action": "stop", "output": "No new invoices."}}], "else": {"action": "continue"}}),
            ask(3, "invoice-checker", "List every invoice you are given as one item. Its id is the invoice number, its title the supplier and the amount. Choose exactly one branch. Put all facts of the invoice into the text.", fan_out=True),
            ask(1, "purchasing-assistant", "Release this invoice in SAP. Answer in one sentence what you did.", "clean"),
            ask(1, "invoice-checker", "Explain in at most four lines why this invoice needs a decision. Name both amounts and the difference in percent.", "difference"),
            step(2, "approval", {"title": "Release this invoice in spite of the difference?", "expires_after_hours": 72}, "difference"),
            ask(3, "purchasing-assistant", "The invoice was approved. Release it in SAP. Answer in one sentence what you did.", "difference"),
            ask(1, "purchasing-assistant", "Block this invoice in SAP. The reason is that the supplier is blocked. Answer in one sentence what you did.", "blocked"),
            step(4, "http", {"destination": "MOCK_REST", "method": "POST", "path": "/messages", "body": "{{text}}", "content_type": "text/plain"}),
        ],
    },
    {
        "name": "Supplier review", "description": "Reviews suppliers whose certificate ends, with a credit check for each, three for each run.",
        "max_parallel_items": 3, "skip_seen_items": True, "run_timeout_seconds": 1800, "on_unknown_branch": "skip",
        "branches": [
            {"key": "certificate", "position": 1, "description": "The certificate has ended or ends within 30 days."},
            {"key": "rating", "position": 2, "description": "The rating is 3 or lower."},
        ],
        "steps": [
            ask(1, "supplier-reviewer", "List the suppliers that are not blocked and whose certificate has ended or ends within 90 days, or whose rating is 3 or lower. One item for each supplier: its id is the supplier number, its title the name. Choose every branch that fits.", fan_out=True, config={"max_new_items": 3}),
            ask(1, "supplier-reviewer", "Write the reminder about the certificate to this supplier, at most five lines, following the company policy.", "certificate"),
            step(1, "http", {"destination": "MOCK_REST", "method": "GET", "path": "/credit/{{item.id}}"}, "rating"),
            step(2, "transform", {"template": "Credit check of {{item.title}}: score {{json.score}}, risk {{json.risk}}."}, "rating"),
            ask(2, "report-writer", "Write a review of this supplier in at most five lines."),
        ],
    },
    {
        "name": "Month-end report", "description": "Asks for the year, compares plan and actual, computes the difference and waits for an approval before the report is sent.",
        "max_parallel_items": 1, "skip_seen_items": False, "run_timeout_seconds": 1800, "on_unknown_branch": "fail", "branches": [],
        "steps": [
            step(1, "input", {"title": "Year of the report", "question": "For which year should the cost report be written? Four digits, for example 2026.", "expires_after_hours": 48}),
            ask(2, "finance-analyst", "Read actual and planned costs by cost centre for the year in the answer. Answer with a JSON list only, without any other text: [{\"center\": name, \"actual\": number, \"plan\": number}]."),
            step(3, "python", {"code": "import json, re\nrows = json.loads(re.search(r'\\[.*\\]', text, re.S).group(0))\nrows.sort(key=lambda r: r['plan'] - r['actual'])\nlines = [f\"{r['center']}: actual {r['actual']:,.0f}, plan {r['plan']:,.0f}, difference {(r['actual'] / r['plan'] - 1) * 100:+.1f} %\" for r in rows]\nactual, plan = sum(r['actual'] for r in rows), sum(r['plan'] for r in rows)\nlines.append(f'Total: actual {actual:,.0f}, plan {plan:,.0f}, difference {(actual / plan - 1) * 100:+.1f} %')\noutput = '\\n'.join(lines)\n", "timeout_seconds": 10}),
            ask(4, "report-writer", "Write the cost report from these figures. At most twelve lines."),
            step(5, "approval", {"title": "Send this cost report?", "expires_after_hours": 48}),
            step(6, "http", {"destination": "MOCK_REST", "method": "POST", "path": "/messages", "body": "{{text}}", "content_type": "text/plain"}),
        ],
    },
    {
        "name": "A run that fails", "description": "Calls a system that answers with an error, to see what a failed run looks like.",
        "max_parallel_items": 1, "skip_seen_items": False, "run_timeout_seconds": 120, "on_unknown_branch": "fail", "branches": [],
        "steps": [step(1, "http", {"destination": "MOCK_REST", "method": "GET", "path": "/exchange-rates"}), step(2, "http", {"destination": "MOCK_REST", "method": "GET", "path": "/status/500"})],
    },
]

if __name__ == "__main__":
    path = Path(__file__).parent / "examples" / "bundle.json"
    path.write_text(json.dumps({"skills": SKILLS, "agents": AGENTS, "workflows": WORKFLOWS}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
