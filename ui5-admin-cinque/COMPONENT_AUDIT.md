# Agent console component audit

Updated: 2026-12-22. The contracts are those of `vendor/cinque-core-0.0.1.tgz` and `vendor/cinque-ui-0.0.1.tgz`, packed from the branch `fix/menu-focus-and-sidebar-footer` of `cinque-packages`. The workspace still uses the older single package. The server decides every permission; hiding a control is no authorisation.

| Interaction | Component | Data and behaviour |
|---|---|---|
| Frame | AppShell, AppHeader, Sidebar, SidebarGroup, SidebarItem | Three groups: Build, Data sources and Operate. The button beside the name folds the sidebar to icons; the browser remembers it (`console-folded`). At ≤ 833px the sidebar is a layer behind the menu button of the AppHeader. |
| Foot of the sidebar | Slot `footer`: Menu with a SidebarItem and Avatar, Popover with a Button and its `badge` | The same controls on every size. Folded, they stand one above the other. |
| Notifications | Popover, Item, `badge` of the Button | `/admin/api/notifications`, only while the page is visible and in use. Opening the list marks what it shows as read. |
| Settings | Dialog, Sidebar (embedded), Search, Select, SaveStatus, Accordion | Over the current page, one size for all sections. The list of sections is a Select below 600px. No save buttons: a choice is saved when it is made, a text when its field is left; the header says when. Closing saves what is still open and asks only about what could not be saved; Cancel opens the dialog again with what was typed, since a Dialog cannot refuse to close. The model providers are sections of an Accordion with their switch beside the heading. |
| Account | Menu, ThemeToggle (group), OptionGroup | In the header of the menu, over its entries: light, dark or system (shared with the workspace), and the themes Evergreen, SAP Fiori and Cinque as small pictures, drawn on the part `base` of each Option in `theme/looks.css`. The entries: settings, links to the workspace and the other administration. |
| Lists | Table, Search, Select, Menu per row, Status, Empty, Skeleton | A list that is opened shows no old rows: they would move under the pointer when the answer arrives. Less important columns are left out on a phone. |
| Forms | Tabs (line), Field, Input, Textarea, Select, Switch, NumberInput, MultiSelect, Checkbox | Required fields are named before anything is sent. A refusal (422) opens the tab of its field and marks it. |
| Unsaved changes | AlertDialog | Asked for links, Back and typed addresses; the browser asks when the tab is closed. |
| A tool of an agent | Dialog, fields by kind and sign-in mode | A stored secret is never shown; an empty field keeps it. |
| More rights | AlertDialog before the save | Names what the agent may do afterwards and could not before (writes, sending, approving, SELECT). |
| Steps of a workflow | Card per line, ItemGroup, Item, Menu, Dialog | Main line, branches, join. Fields by kind of step; the same rules as the server. |
| A run | DetailList, Status, Timeline, Accordion, Markdown | Read again every 3 s while something runs. No progress in per cent: the API has none. |
| A decision | Dialog, Textarea, two outline Buttons | The text is plain text, never markup. Neither decision is emphasised. |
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
