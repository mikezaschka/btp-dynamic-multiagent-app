# Unified agent workspace

UI5 1.154 with Cinque components, inspired by the Jule workspace. This first
milestone includes real conversations and personal/shared agent management.

## Run locally

From the repository root:

```sh
npm ci --prefix ui5-workspace
npm --prefix ui5-workspace run build
.venv/bin/python app.py
```

Open http://127.0.0.1:7932/workspace/ . FastAPI serves the self-contained build,
including its UI5 runtime. `/workspace` redirects to the trailing-slash URL.
For frontend development, keep the Python server running and use
`npm --prefix ui5-workspace start`, then open http://localhost:8083/index.html .
The development server proxies the unchanged chat, admin, inbox and OAuth routes.

## Scope and authorization

- `/workspace` is XSUAA-protected with the user scope at the approuter and
  requires a valid authenticated user at the backend, matching the existing
  chat dependency. Local development retains the existing no-XSUAA behavior.
- Personal agents use `/chat/api/my/agents`. Non-admin shared-agent views use
  the filtered `/chat/api/catalog` response only. Instructions and connector
  configuration are never requested by those views.
- `/admin/api/whoami` detects admin capability; 403 is an expected outcome.
  Shared configuration reads/writes use `/admin/api/agents`, whose admin
  checks are unchanged. Every write still goes through server validation.
- Shared editors preserve fields managed by the full admin. Detailed OAuth,
  destination and invocation settings remain available at `/console/`.
- Skills can be attached to agents here; standalone skill editing and the
  other administration areas are outside this milestone.
- The Claude CLI provider streams partial text from StructuredOutput events.
  Application tools execute only after schema validation. Token usage remains
  estimated; the response footer labels this. Text and extracted documents are
  supported; raw image/binary model inputs are still rejected explicitly.

## Behavior

The layout follows the Jule example of Cinque: a rail, the conversation list,
a pane, and a side panel for the steps of an answer, the context and the file
preview. `COMPONENT_AUDIT.md` maps each interaction to its control and API.
UI5 owns routes and JSON-model binding. On phones the rail lies under the page
and lists and panels are overlays; the composer follows the visual viewport.
The theme (Evergreen, Cinque, and SAP's Horizon, Quartz and high contrast) and light, dark or system are chosen in the account menu. The console has the same choice. `webapp/theme` is a copy of the console's folder: change it there, then `npm run sync`.

No backend conversation endpoints exist for branching, pinning, editing past
messages, regeneration, voting or voice; no placeholder controls are exposed.
No Jule demo data or scripted model is used.

## Inbox

The inbox shows the waiting approvals and questions of the workflows, for a
reader with the role Agent Approver or the admin role. It uses the unchanged
`/inbox/api`. `view/Inbox.view.xml`, `controller/Inbox.controller.ts` and the
pure rules in `model/inbox.ts`, which mirror the server's checks and add none.
At the approuter `/workspace` needs the `user` scope: a person who holds only
Agent Approver keeps using `/ui5inbox`, and `/inbox` still leads there.

## Verification

```sh
npm --prefix ui5-workspace run typecheck
npm --prefix ui5-workspace run lint
npm --prefix ui5-workspace test
.venv/bin/python -m pytest tests/test_auth_middleware.py -q
```

Browser tests use mocked API responses to exercise user/admin boundaries,
CRUD, streaming, navigation and phone/tablet/desktop layouts. They default
to the built `/workspace/`; set `WORKSPACE_URL=http://localhost:8083/` for the
development server. Chrome must be installed. Device profiles emulate mobile
viewports and touch; they do not replace physical iOS/Android verification.

## Cinque dependency

`vendor/cinque-core-0.0.1.tgz` and `vendor/cinque-ui-0.0.1.tgz` are build snapshots of a local
checkout of the Cinque packages, the same as in `ui5-admin-cinque/vendor`. They avoid a
machine-specific dependency path. Nothing is published.
The original package metadata and license are retained. To update, pack those
packages, replace the tarballs, run npm install here, then rebuild and test.

The MTA build copies this app's `dist` into the Python module's
`workspace-static/`. Deployment was not performed as part of local setup.
