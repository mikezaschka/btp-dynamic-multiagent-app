# Agent console component audit

Updated: 2026-12-22. The contracts are those of `vendor/cinque-core-0.0.1.tgz` and `vendor/cinque-ui-0.0.1.tgz`, packed from the branch `fix/menu-focus-and-sidebar-footer` of `cinque-packages`. The workspace still uses the older single package. The server decides every permission; hiding a control is no authorisation.

| Interaction | Component | Data and behaviour |
|---|---|---|
| Frame | AppShell, AppHeader, Sidebar, SidebarGroup, SidebarItem | Three groups: Build, Data sources and Operate. The button beside the name folds the sidebar to icons; the browser remembers it (`console-folded`). At ≤ 833px the sidebar is a layer behind the menu button of the AppHeader. |
| Foot of the sidebar | Slot `footer`: Menu with a SidebarItem and Avatar, Popover with a Button and its `badge` | The same controls on every size. Folded, they stand one above the other. |
| Notifications | Popover, Item, `badge` of the Button | `/admin/api/notifications`, only while the page is visible and in use. Opening the list marks what it shows as read. |
| Settings | Dialog, Sidebar (embedded), Search, Select, SaveStatus, Accordion | Over the current page, one size for all sections. The list of sections is a Select below 600px. No save buttons: a choice is saved when it is made, a text when its field is left; the header says when. Closing saves what is still open and asks only about what could not be saved; Cancel opens the dialog again with what was typed, since a Dialog cannot refuse to close. The model providers are sections of an Accordion with their switch beside the heading. |
| Account | Menu, ThemeToggle (group), OptionGroup | In the header of the menu, over its entries: light, dark or system (shared with the workspace), and the five families of themes as small pictures (the settings name each theme of SAP), drawn on the part `base` of each Option in `theme/looks.css`. The entries: settings, links to the workspace and the other administration. |
| Agents: list and detail | Columns, ItemGroup and Item (links), Status, Search, Select, Empty; in the second column the view Agent | Both addresses (`#/`, `#/agents/1`) lead to one page. Side by side from 800px of its own width, else one after the other with a Back button. The list is read when the page is entered and after a save, a copy or a delete, not when another agent is opened. Two workarounds: the layout is set at the element, and the router leaves a page alone that is there already; otherwise UI5 moves the nested view in the document, and the focus and the scroll position are lost. The split cannot be dragged: Columns has no handles. |
| An agent | Page (`embedded`, `stickyHeader`; slots `media`, `title`, `actions`, `footer`), Tabs with Overview and Configuration, AnchorNav, Card, FormGroup, Dialog | The configuration is one page of seven sections; the row of entries says which one is in view. The footer is there while an agent is new (Cancel, Create) or changed (Discard, Save). A refusal is said in the footer, and the page goes to the field. What a switch opens is shown with it, and when it is refused. |
| Lists | Table, Search, Select, Menu per row, Status, Empty, Skeleton | A list that is opened shows no old rows: they would move under the pointer when the answer arrives. Less important columns are left out on a phone. |
| Forms | Field, Input, Textarea, Select, Switch, NumberInput, MultiSelect, Checkbox | Required fields are named before anything is sent. A refusal (422) leads to its field and marks it. |
| Unsaved changes | AlertDialog | Asked for links, Back and typed addresses; the browser asks when the tab is closed. |
| A tool of an agent | Dialog, fields by kind and sign-in mode | A stored secret is never shown; an empty field keeps it. |
| More rights | AlertDialog before the save | Names what the agent may do afterwards and could not before (writes, sending, approving, SELECT). |
| Steps of a workflow | Flow with FlowNode, FlowLink and FlowGroup; Command as picker; docked Drawer; SaveBar; `UndoHistory` | Top to bottom, in the order things run. The frame "For each item" holds the branches and what follows them. `model/workflowGraph.ts` makes the picture from the steps and says what is wrong; the same rules as the server. What is chosen is edited beside the picture, or over it below 1200 px. |
| Instructions and prompts | Editor with `format="markdown"`, `source`, `expandable` | Every text an agent is told. A block nobody changes is sent as it is stored; a table or a tag stands there as the Markdown it is. |
| A run of an agent | DetailList, Status, Timeline, Accordion, Markdown | Read again every 3 s while something runs. No progress in per cent: the API has none. |
| A run of a workflow | Flow with `state` and `dimmed` on its blocks and lines, docked Drawer, Item, Status | The picture of the workflow with the way of one item or of all. A run does not keep its definition: where the workflow of today does not hold what ran, the picture is made from the steps of the run and says so. `model/runGraph.ts` |
| A decision | The panel of the step that waits: Textarea, two outline Buttons | The text is plain text, never markup. Neither decision is emphasised. |
| Prices, cost | Input rows, Table | `≈` marks an estimate; "partly priced" and "no price for this model" are said as such. |
| Import | FileUpload, AlertDialog | Names what the file replaces and opens before anything is sent. |
| Results | Toaster (at the bottom where the window is narrow, so that Back and Save stay free); Alert for errors | "Saved, but not active yet" stays until it is closed. |

## What Cinque needs around it

- Dialogs stand in the content of their view. `mvc:dependents` did not render them in the older package; it is not tried again with this one.
- Events carry no parameters: handlers read the control.

## Found with this console, and fixed in Cinque

Each has a test in `packages/ui/src/SidebarFoot.test.ts` of `cinque-packages` that fails without the fix. The workarounds of this console are removed.

| Finding | Now |
|---|---|
| Escape in a Menu or Popover left the focus on `body`. | It goes back to the trigger. |
| Chrome warned about `beforetoggle` whenever a popup closed. | The popup was closed twice. It is closed once. |
| A long label ran out of its Button. | It is cut with an ellipsis. |
| `Text lines` cut without an ellipsis in the footer. | It has one. |
| A Menu was never narrower than its trigger: a long user name pushed the bell out of the sidebar. | It gives way, and the name is cut. |
| An Avatar in a SidebarItem was read with the label: the name came twice. | Once. |
| Padding on `cq-tab` counted for hidden tabs. | It does not. |
| `PasswordInput` kept the password when its binding became empty. | It is emptied. |
| A Dialog stayed, empty, after Back. | It closes with its page and fires `close`. |
| The height, icon and text of a sidebar entry were written out: no density and no theme changed them. | Tokens: `--cq-sidebar-item-height`, `-icon-size`, `-font-size`. |
| A toast that opened under the resting pointer never went away. | Only a pointer that moves over it holds it. |

Already in the newer Cinque, and used now: the sidebar that folds, its footer when folded, a SidebarItem as the user row, the `badge` of a Button, the sidebar as a layer on a phone.

Still missing: an entry of the sidebar does not say outside its shadow root that it is the active one. The controller writes `data-here` for the themes.

## Added to Cinque for the page of an agent

Found while building it (2026-12-22) and worked around here at first. Cinque has them now, and the workarounds are gone.

| Component | What it does now | Used for |
|---|---|---|
| SaveBar (new) | Comes with the first change, says so, and has Save and Discard | The bar under an agent; for a new one it says Create and Cancel |
| AnchorNav | `sticky`, and it no longer scrolls back what the reader scrolled | The sections under Configuration |
| Page | Its header stands at the top of a box that scrolls itself | The agent beside the list |
| Card | `description` and `actions` | Every section |
| FormGroup | `description`, and a switch that opens it (`switchable`) | Run endpoint, Invoke API, Deep agent |
| Textarea | Fills the height it is given; `expandable` opens it large | Python code |
| Editor | Markdown that is not changed stays as it is written; a source view; `expandable`; fills a height | Instructions, prompts, skills |
| Item, Alert | A long address breaks; the text of an Alert keeps its lines | Tools, errors of the server |
| Columns | `resizable`; the focus and the scroll position stay when UI5 draws it again | List and agent; the width is kept in this browser |

Skills use the same page since 2026-12-23: list and detail in Columns, Card, SaveBar and the Editor, with the shared base `webapp/controller/Desk.ts`. No new gap came up.

Still open: AppShell and Tabs do not keep the focus in a nested view when UI5 draws them again.

## Found with the data sources (2026-12-23)

OData services and Analytical queries use the same page as agents and skills. One gap is still worked around:

| Gap | Here |
|---|---|
| No field takes free text and offers suggestions: Combobox accepts only its entries. A destination may be typed when the list cannot be read | An Input with a Popover and Command, "Choose a destination" |

## The console without a layout of its own (2026-12-23)

`css/console.css` went from 667 lines to 91. Part of the old rules was never needed: every wrapper has `width` and `height`, Switch and Checkbox have a `description`, Dialog has sizes. The rest was missing in Cinque and is there now, additive:

| Component | What it does now | Used for |
|---|---|---|
| Page | `fill`, `plain`, a `toolbar`, tokens for its edges, widths and header; one line under the last of its bars | Every page and list: all titles have one size and stand on one line |
| Table | `variant="outline"`; `hide-below` on a TableHead takes a column away where there is no room | Workflows, Runs, Sources |
| Item, ItemGroup | `lines`, `plain`, `flush`, columns that stack when narrow | The facts of an agent, settings, import |
| Tile, Chart (`@cinque/charts`) | A figure that is one button; stacked columns and bars whose colours mean what the status dots mean | Home |
| Grid, Stack | `fill`; `min-width`; `min-column-width` | Tiles of Home, search rows; short fields of a form stand side by side where each has 24rem |
| Accordion | In a card its headings stand under the one of the card, and nothing is cut off | Contents of a source |
| Option | The part `selected`, for the chosen one | The pictures of the themes |
| Flow | Tokens for the grid and for a quiet line | High contrast: the grid steps back, the links of the map are seen |
| App header, badge | With a theme of UI5 the bar's own buttons have its colour, a tag the line of its state | Quartz: the menu button on the dark bar; high contrast: a tag is seen |
| Flow | A line looks for a free side when the next block stands close to the one it faces; tokens for its frame | The map: no line runs over a block |
| Dialog, Icon, Text, Heading, Alert | `fill`; `tone`; `wrap` | Settings, states, reports |
| All fields | `--cq-field-width` | Fields as wide as their place |

Family tokens are new for Page, Flow and FormGroup.

The map is also the editor of the links: `Flow` with `editable`, `connect`, `removeRequest`, `history` and `layoutChange`, and a docked `Drawer`. No CSS was added for it.

`connectAcross` and `noConnect` show where a line may end while it is drawn, lines go around the title of a source, and `reveal` shows both ends of a line beside the panel.

The labels of the lines keep clear of each other, of blocks and of titles.

Still open: two lines of the map may share a stretch; a TagInput takes only its fixed separators.
