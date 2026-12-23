# Agent console

A second administration of the agents, workflows and runs, built from Cinque
components as UI5 controls. It is served at `/console/` and uses the existing
`/admin/api`: no route, table or permission is new. `/admin` stays the
supported administration, and the SAPUI5 one stays at `/ui5admin`.

## Run it

```bash
npm ci --prefix ui5-admin-cinque
npm --prefix ui5-admin-cinque run build
python app.py                      # http://127.0.0.1:7932/console/
npm --prefix ui5-admin-cinque start   # or: development server on 8084
```

The page and all its files need the `admin` scope, like `/admin/api`. Without a
build the server answers 503. On BTP the module `ui5-admin-cinque` of `mta.yaml`
builds the app into `console-static/` of the backend.

## Themes

The menu of the account offers five families, each light and dark; the settings
name each theme of SAP by itself. The browser keeps the choice (`agent-look`,
`workspace-mode`), and the workspace has the same.

| Family | Its themes | Sidebar entry, icon, text | Button |
|---|---|---|---|
| Evergreen (default) | The house theme of the agent applications: pine, lime, Geist | 36, 18, 15 px | 36 px |
| Cinque | The library as it is | 36, 18, 15 px | 36 px |
| Horizon | Morning Horizon, Evening Horizon | 40, 18, 14 px bold | 36 px |
| Quartz | Quartz Light, Quartz Dark | 44, 18, 14 px | 36 px |
| High contrast | Horizon High Contrast White, Horizon High Contrast Black | 40, 18, 14 px bold | 36 px |

The last three are SAP's: colours, shapes and heights come from UI5 itself, weak
contrasts included. "System" follows the device; with a theme of SAP it also
follows a wish for more contrast.

Views name an icon once, by its Tabler name. With a theme of SAP `webapp/theme/sap-icons.ts` gives each name the icon of SAP (`sap-icon://…`), the ones Cinque draws inside its components included. An icon that is new in a view gets a line there; a test fails while one is missing.

These are the sizes with a mouse. On a touch screen every theme has Cinque's
touch sizes: entries and controls of 44 px.

`webapp/theme` knows nothing of the console: another UI5 application with Cinque
takes the folder, links `evergreen.css` and `looks.css`, and calls `applyTheme`. The workspace has a copy (`npm run sync` there; its build fails when the two differ).
Colours are changed in `evergreen.theme.json`; `npm run theme` writes the
stylesheet and measures the contrast of every pair. `css/console.css` holds the frame of the window and the tokens this application sets;
pages, lists, forms and tables have no rules of their own. Set a token there before you write a rule.

## What it covers

| Page | What you do there |
|---|---|
| Home | figures that lead to what they count, charts (runs by day, what runs most, cost or tokens by month), what needs attention, the latest runs, and the first steps until an agent has worked. The tour starts here and in the user menu |
| Agents | the list, grouped by enabled and disabled, with search and filter; the agent that is open stands beside it, or takes the full width. In a narrow window one after the other |
| Agent | an overview to read, with recent runs and sign-ins, and the configuration on one page in sections: basics, instructions (also large), tools (MCP servers and every built-in), skills and peers, access, automation (run endpoint, invoke API), deep work. Save and Discard come with the first change; run, duplicate, delete |
| Skills | create, edit, delete |
| Workflows | built as a picture: steps on the main line, for each item, in branches and after them, all step kinds, undo, limits, run now; a run is shown on the same picture |
| Runs | runs of agents and workflows, their report, tokens and cost, decisions of approval and input steps, taken at the step that waits |
| Data sources | Overview: state, a test call and the search agents use |
| Data catalogue | list and detail: what agents are told about a source and its contents, hints, links to other sources, trying a question, reading again. It opens with the map of all sources, where links are drawn from block to block, changed, removed and taken back; where a source stands is kept in the browser |
| OData services | list and detail: connection, entity sets with their fields, operations, import from `$metadata`, who uses it, test call, duplicate, delete. A save that lets agents write, or read more, names what it opens and asks |
| Analytical queries | list and detail: connection, reading measures, dimensions and variables from SAP, who uses it, test call, duplicate, delete |
| Settings | A dialog over the page, opened from the user menu or by `#/settings?tab=…`. Every change is saved at once, a text when its field is left: model, appearance, orchestrator, reload, providers, prices and billed cost, source search, import and export |

Left to the SAPUI5 administration: the 3D view of the catalogue graph. It shows the same data as the map.

## Shared code

`webapp/shared/` is a copy of the rules and the API client of
`ui5-admin/webapp` (33 files), so both administrations check the same things.
Do not edit it: change the original, then `npm run sync`. The build fails when
the two differ.

## Checks

```bash
npm run typecheck && npm run lint && npm run build
CONSOLE_URL=http://127.0.0.1:7932/console/ npm test
```

The browser tests run on a desktop, tablet and phone size against a stateful
stand-in for the API (`tests/fake.ts`); they need the built app served, but
write nothing to its database. [COMPONENT_AUDIT.md](COMPONENT_AUDIT.md) says
which component carries which interaction.
