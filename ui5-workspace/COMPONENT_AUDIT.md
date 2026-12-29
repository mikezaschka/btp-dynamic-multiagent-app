# Workspace component audit

Updated: 2026-12-23. Scope: the unified workspace at `/workspace`, rebuilt on the layout of the Jule example of Cinque (`cinque/packages/ui5-app/webapp/jule`). Existing APIs and permissions remain authoritative. The accent is the blue of the UI5 Horizon theme, not Jule's violet.

| Interaction | Component / decision | Data and behavior |
|---|---|---|
| Frame | Stack rail (Mark, places, account), list, pane; as Jule | Phone (≤ 40rem): the rail lies under the page; list and side panels are full overlays. |
| Conversation list | Item (outline, sm) rows in collapsible groups, Popover + Search, Menu per row | Groups Today / Yesterday / Previous 7 days / Older from `updated_at` (as the original chat). Server search `q`, paging `before`. Rename and Delete per row. |
| Pane head | Text title, Menu (New, Rename, Context, Files and code, Delete) | Existing PATCH / DELETE. |
| Greeting | Mark, Heading, Text, Link; prompt in the middle of the page | Time-of-day greeting; no invented suggestions. |
| Transcript | Conversation, Message, Markdown | History and SSE updates. The time of a question stands in the `header` slot of its message, over the bubble and across the row. |
| Running answer | Icon / Spinner rows + Shimmer in `before` | Real tool and delegation parts (last five) and the server's note text. |
| Answer actions | CopyButton, icon Buttons with Tooltip, caption | Copy, Steps, Files and code; "Worked for …" from the usage part. |
| Steps of an answer | Side panel: ToggleGroup, Plan (plain) + PlanStep (collapsible), CodeBlock | Tool and agent parts with status, duration, tokens, input and result. Replaces the AccordionItem + ToolCall of the previous pass (Jule's structure). Tool execution is not model reasoning: no Reasoning. |
| Usage | Label / value rows in the side panel | The `usage` part of the turn; estimates are labelled. |
| Context | Same side panel, tab Context; ContextMeter (interactive, inside) before Send | Estimated tokens against the model window. Unknown window: meter hidden, details via menu. Attachment inclusion is a Switch per file (existing POST). |
| Agent of the turn | Menu behind @ (My agents / Shared agents) + removable Chip | Existing PATCH `agent_ref`; no chip means the orchestrator. |
| Model | Menu behind a quiet Button at the end of the tools | Existing PATCH `model`. |
| Advanced tools | Checkbox MenuItem in the + menu, removable Chip | Developers only; the server still decides (403). |
| Attachments | + menu, hidden file input, Chips in the prompt `header`; paste and drop | Existing multipart upload and limits. FileUpload not substituted (lifecycle differs). |
| Files of an answer | Item (outline) cards with Link download; Artifact side panel | The existing sanitized renderer in a same-origin frame. Focus returns to the opener. A dashboard is drawn with our own controls instead, see Dashboards. |
| Pane and side | Resizable + ResizablePanel; the handle is the gap between them | The reader drags the handle or uses the arrow keys; the share is kept per panel kind (details, files) in localStorage. At ≤ 52rem the side lies over the pane and there is no handle. |
| Errors | Alert (destructive, dismissible); toast for confirmations | Errors stay until dismissed; "Sign in again" on 401. |
| Agents | Tabs (line), Item cards, Status, Menu, Empty, Search | Personal via `/chat/api/my/agents`, shared via catalog (or admin API for admins). Own skills via `/chat/api/my/skills` in a Dialog, also from the form of an agent; shared skills read-only. |
| Agent editor | Card sections, Field, Input, Textarea, Select, Checkbox | Unchanged payloads; unsaved-changes guard (AlertDialog). |
| Inbox: place | Rail Button with Badge, only for `/chat/api/me.approver` | The count of `/inbox/api/count`, also in the button's name. Hiding it is no authorisation: `/inbox/api` checks the role on every call. |
| Inbox: list | Tabs (line), ItemGroup + Item (outline), Status, RelativeTime, Empty, Skeleton | `items?status=waiting\|decided`, at most 200, newest first. Read again every 15 s while the page is visible and in use; the count alone once a minute elsewhere. |
| Inbox: item | DetailList, Card, Text, Field + Textarea, Badge, Status | The text was written by a model or read from a system: shown as plain text with its line breaks, never as markup. `## From` headings stay as they are, a text could imitate them. |
| Inbox: decision | Two outline Buttons in a footer that stays in view, toast at the top | No button is emphasised: neither decision is the suggested one. Both are off while one is sent. An unsent note or answer is kept per item until it is sent. 422 at the field, 409 / 404 with the server's text and the item read again. |
| Inbox: narrow | List or item, never both (≤ 52rem) | Back leads to the list; after a decision the list is shown, on a wide page the next item. |
| Appearance | ThemeToggle (group) and OptionGroup in the header of the account menu | The five families of the console, from the same folder; `workspace.css` names no colour of its own. |
| Request of a connector | Card (sm), Detail (horizontal), ScrollArea, Status + Text, Alert, two outline Buttons | The `confirm` parts of an answer and `/chat/api/conversations/{id}/confirmations/{id}`. Text only; invisible characters are written out. Sent once; 409 or no answer: the request is read again. It expires on its own. Not `cq-confirmation`: a press there says "Allowed" at once, before the server decided, and it has no state for sending, failed, expired or unknown. |
| Memory | Switch with description, Card per memory, ItemGroup + Item, Dialog with Field, Input and Textarea, AlertDialog | `/chat/api/my/memory`; only where `/chat/api/me.memory` is on. The address holds the open note (`#/memory/{id}`). A dialog cannot refuse to close: with something unsaved it opens again under the question. |
| Saved to memory in an answer | Icon, Text, Link | The `memory` parts. A save to "About me" says that it reaches all agents. |
| Channels | Item, Badge, Spinner, Button in the list of the conversations; Conversation (`layout="thread"`) + Message (`author`, `authorIcon`, `authorTag`, `showTime`, `mentions`), Markdown (`mentions`), PromptInput (`mentions`, `attachTypes`), AvatarGroup, Card | `/chat/api/channels`; only where `/chat/api/me.channels` is on. One list with the conversations, no place of its own in the rail: the unread messages are counted on Conversations. The address holds the open channel. One live stream, closed while nobody looks at the page; what was missed is read by position. That everyone sees the answers is said over the messages, before somebody writes. An agent that acts with the reader's sign-in asks on a card, and only the reader; neither button is the suggested one. Files are downloads: the preview renderer reads conversations only. |
| People and agents of a channel | Dialog, Item + Avatar, Combobox (`manual` for people), Input + CopyButton, AlertDialog | The owner changes, everybody else reads. The link made here opens the workspace; the one the server answers opens the classic chat with the same token. |
| Routines | Card, Switch, Status + Text, Link, Dialog with Field, Input, Select, Textarea and TimeInput, AlertDialog | `/chat/api/my/routines`; only where `/chat/api/me.routines` is on. The server keeps the schedule in UTC, the page shows the reader's clock. Read every 5 s while one runs, else once a minute, only while the page is in use. |
| Connectors | Card, Switch, Badge, Status + Text, Alert, Skeleton, Empty, AlertDialog | `/chat/api/my/connectors`; only where `/chat/api/me.connectors` is on. The sign-in opens in the click and the list is read every 2 s while its window is open, at most 5 minutes, and again when the reader comes back. Creating a connector stays with the administrator. |
| Missed sign-in in an answer | Card (sm), outline Button | The `connector` parts. The state is read again when a conversation opens: a notice that was settled since is not shown. |
| Deferred | Sources/Citation, Branch, Checkpoint, feedback, retry | No backend contract; no decorative controls. |

## Dashboards (2026-12-29)

| Part | Controls | Notes |
|---|---|---|
| List | ItemGroup, Item (outline, `href`), Status, Empty | Title, agent, last refresh and what is wrong. Read every two seconds only while one refreshes. |
| One dashboard | Heading, Status, Alert, Menu, AlertDialog | A refresh keeps the old data until the new is there. Needs a sign-in: button to Connectors. One set to refresh when it is too old does so when opened, but not after a failure. |
| Figures and charts | Card, `@cinque/charts` Tile, Chart, Pie, Scatter | Every chart can be shown as a table. The unit stands under the title: the labels in a chart have no room for it. |
| Table, list, agenda, text | DataTable (`manual`), ItemGroup, Badge, Collapsible, DetailList | Sorting takes all rows, not only those shown. Texts only, never markup. |
| Layout | CSS grid with container queries | Twelve columns, every row filled. The widths are ours: the API stores order and visibility only. |
| Save and edit | Dialog, Field, Select, reorderable ItemGroup | One form for both. Order and hiding, no free placement. |
| In an answer | Side panel, the same fragment | Replaces the preview frame for dashboards. |

## Cinque changes made for the workspace (2026-11-18)

- `cq-resizable`: parts `handle` and `grip`, so a layout whose panes stand apart can make the handle its gap.
- `cq-message`: slot and part `header`, a line over the message outside the bubble (the time of a question). The width of a message now holds for bubble and actions, not for the host.
- `cq-item`: `accessible-name` (`accessibleName`) for an interactive row or link. Not used by the workspace yet.
- Clean-up of the earlier pass: `cq-prompt-input` documents its parts `footer`, `tools`, `actions`; the button of an interactive `cq-context-meter` is the part `base` (was `button`, a name the parts vocabulary refuses).

## Gaps still open in Cinque

- An interactive Item with a Link or Menu in `actions` nests interactive elements.
- `cq-item` does not hand `focus()` to its button (no `delegatesFocus`). After a decision the inbox focuses the button in the shadow tree itself.
- An outlined `cq-item` ignores `--cq-item-border-color`; the inbox sets `--cq-color-border` on the selected row.
- Code highlighting has no ABAP grammar (as in the original chat).
- `scripts/docs.test.mjs` still fails one check from the earlier pass: the UI5 surface (`contract/ui5.json`, written by `packages/ui5-app`) does not know `valuePlacement` of ContextMeter yet.

## Not carried over from the original chat

Import/export of agents and skills, and the HTML download of a dashboard (its data file can be downloaded). Documents and code are shown through the existing preview renderer.

## Verification

`npm run build`, `typecheck`, `lint`, `npm test` (Playwright, intercepted API fixtures; desktop, phone, tablet). `SHOTS=<folder> npm test` writes screenshots of home, chat, steps, context, artifact, working, list, agents, editor, dark, the inbox and the short phone viewport. The inbox was also run once against a throw-away backend: one approval and one question decided, both workflows completed. Fixtures do not establish live model behavior or physical-device keyboards.
