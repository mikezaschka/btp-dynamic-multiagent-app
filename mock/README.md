# Mock systems for local use

SAP and a few other systems, made up, so that agents, OData services, analytical queries and workflows
can be tried on this machine. The application is not changed for it: it finds the mock through
destinations, as it finds a real system.

```bash
mock/start.sh            # start; loads the examples the first time
mock/start.sh --reset    # start again with a new database and new examples
mock/start.sh --fake     # a scripted model: free, quick, always the same answers
mock/start.sh --only     # the mock systems without the application
```

| | |
|---|---|
| Agent console | http://127.0.0.1:7942/console/ (needs `npm run build` in `ui5-admin-cinque` once) |
| Chat | http://127.0.0.1:7942/workspace/, the original at http://127.0.0.1:7942/ |
| Mock systems | http://127.0.0.1:8465, user `mock`, password `mock` |

It runs beside your own application: other port, own database (`mock/mock.db`). Without `--fake` the agents
use the model of your `.env`, so answers cost what they always cost.

## Beside the original

`mock/original.sh` starts the application as it was before our work, on the same mock systems, to do the same things in
both. It stands in a folder of its own (`../multi-agent-app-original`, a git worktree) with its own database
(`mock/original.db`), which starts as a copy of `mock/mock.db`; `--reset` copies it again. The mock data is shared: what
one of them writes, the other one reads.

| | Ours | Original |
|---|---|---|
| Administration | http://127.0.0.1:7942/console/ | http://localhost:8180/index.html |
| Chat | http://127.0.0.1:7942/workspace/ | http://127.0.0.1:7943/chat |
| Inbox | in the workspace | http://localhost:8182/index.html |

## What there is

One CAP application (`srv/`, `db/`) with one set of made-up data (`lib/data.js`). The dates follow today.

| Destination | What answers |
|---|---|
| `MOCK_S4` | OData V2 `/odata/v2/finance`, OData V4 `/odata/v4/purchasing`, analytical queries `2CPLANACTUAL` and `2CSPEND` |
| `MOCK_REST` | `/invoices/new`, `/exchange-rates`, `/credit/{supplier}`, `/messages`, `/tickets`; also `/flaky`, `/slow?ms=`, `/status/{code}` |
| `MOCK_MCP` | an MCP server with policies, stock and a notebook |
| `MOCK_WRONG_LOGIN`, `MOCK_OFFLINE` | nothing, to see what errors look like |

| Workflow | Shows |
|---|---|
| Invoice check | http step, condition, items, three branches, an approval, writing in SAP, a joint last step |
| Supplier review | new items only, three for each run, two branches for one item, http and transform |
| Month-end report | a question to a person, an analytical query, a Python step, an approval |
| A run that fails | an error of another system |

What the workflows sent stands at `/rest/messages`. Data is in memory: a restart brings the first state back.

Make the systems fail on purpose, here the next two OData calls:

```bash
curl -X PUT http://127.0.0.1:8465/control/faults -H 'Content-Type: application/json' -d '{"path": "/odata", "status": 503, "times": 2}'
```

`{"delay": 20000}` makes an answer slow instead. `.venv/bin/python mock/check.py` calls the running mock with the
application's own tools and says what works.

## What it is not

- Everything runs as a technical user. Acting as the signed-in user needs the stack in `deploy/local`.
- No SharePoint, Outlook, Teams, Jira, Bitbucket, Ariba, Confluence or HANA database.
- The analytical queries answer in the form recorded from one real system (`tests/fixtures/ina`). They prove that
  the application works with that form, not that every SAP system answers so.
- CAP is not SAP Gateway. The mock adds the CSRF token and reads `+` as a space in a filter; other differences remain.

Change the examples in `build_examples.py` (agents, workflows, skills; run it afterwards) and
`examples/sources.json` (services, queries), then start with `--reset`.
