# dsh-a2ui — Answer-first A2UI for DeepSeek Harness

> **Make data-heavy AI answers easier to understand.**
> *Let the agent answer with an inline, on-demand A2UI surface when a picture explains better than a paragraph.*

[![Version](https://img.shields.io/badge/version-0.7.3-blue.svg)](./CHANGELOG.md)
[![Protocol](https://img.shields.io/badge/A2UI-1.0-teal.svg)](https://google.github.io/a2ui/)
[![Tests](https://img.shields.io/badge/tests-283%20passed-brightgreen.svg)](./docs/TEST-REPORT.md)
[![React Tests](https://img.shields.io/badge/react%20tests-20%20passed-brightgreen.svg)](./docs/TEST-REPORT.md)
[![awesome · DSH plugin](https://awesome-dsh-plugin.com/badge.svg)](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)

[简体中文](./README.md) | [Changelog](./CHANGELOG.md) | [Architecture](./docs/ARCHITECTURE.md) | [Test report](./docs/TEST-REPORT.md)

**dsh-a2ui** brings Google A2UI 1.0 to DeepSeek Harness (DSH). The agent can generate interactive charts, sortable tables, and forms inline when an answer calls for them. Charts can appear progressively, and hover, legend toggles, and sliders work locally.

### v0.7.3 nested tool display fix

In DSH Agent Mode, interactive surfaces created inside `run_code` appear after the answer even when the tool panel is closed. Multiple surfaces follow the call tree order. Reopening a session with intact call data restores the cards without another model request.

### v0.7.2 compatibility update

Supports the **DSH 0.4 series** from `0.4.0-alpha.2` up to `0.5.0-0` (exclusive), including later prereleases, stable releases, and `0.4.x` patches. The existing DSH 0.2.x and 0.3.x ranges are retained. Update the plugin in place, then restart DSH.

### What's new in v0.7.0

- **Targeted catalog lookups.** Query components, functions, and runnable examples by name.
- **Compact data.** Use array rows in tables and coordinate tuples in scatter or bubble plots, with the same bindings, interactions, and exports.
- **Generation preferences.** Choose economy, balanced, or rich mode and toggle individual capabilities.

[Read the v0.7.0 release notes](https://github.com/ChimeSky/dsh-a2ui/releases/tag/v0.7.0)

---

## Quick start

- **Install v0.7.3 in DSH.** Open Plugins → Add plugin and enter `github:ChimeSky/dsh-a2ui#v0.7.3`.
- **Command line.** Run `dsh plugin --profile desktop add github:ChimeSky/dsh-a2ui#v0.7.3`. Use `web` in place of `desktop` for the web profile.
- **Local package.** Download `dsh-a2ui.tgz` and enter its absolute path in Add plugin. Fresh installs may need network access to fetch the Host dependency. [Release and download](https://github.com/ChimeSky/dsh-a2ui/releases/tag/v0.7.3)

Enter `dsh-a2ui` to install the selected npm registry’s `latest` version. Restart DSH after updating. [npm package](https://www.npmjs.com/package/dsh-a2ui)

---

## Demo

[Watch the dsh-a2ui introduction on Bilibili](https://www.bilibili.com/video/BV1SNsb6fERN/)

### Subscription dashboard

Review subscription metrics and switch between revenue trends and channel breakdowns in a single card. The screenshots use sample data.

![Subscription dashboard with three metrics and a July to December revenue chart](./docs/images/subscription-revenue-trend.png)

![Revenue by channel with a hover detail showing the selected channel's revenue and share](./docs/images/subscription-channel-breakdown.png)

### Interactive quadratic plot

Drag the sliders to change the quadratic coefficient and constant. The plot updates immediately in the card.

![Two sliders adjust the opening and vertical position of a quadratic curve](./docs/images/interactive-quadratic.png)

### Bar chart layouts

Grouped, stacked, and horizontal bar charts in one tab.

![Grouped, stacked, and horizontal bar chart examples](./docs/images/bar-chart-variants.png)

---

## Download trends

![Cumulative npm downloads, GitHub release asset downloads, and repository clones](https://raw.githubusercontent.com/ChimeSky/dsh-a2ui/download-stats/trend.png)

npm covers the whole package, GitHub Release counts the plugin's `.tgz` assets, and GitHub Clones counts repository clones. The chart shows the latest date for each source. [Source data](https://github.com/ChimeSky/dsh-a2ui/blob/download-stats/history.json)

---

## How it decides

The guidance tells the agent to decide from the answer's content, not from a user command:

| Answer content | Surface |
|---|---|
| 3+ comparable rows (options, versions, items, before/after) | `Table`; 2-4 headline numbers as a `Row` of `Stat` |
| Values over time, across categories or as shares | `BarChart` / `LineChart` / `PieChart` |
| Target, progress, coverage | `Progress` / `Stat` with trend |
| A value worth trying, or a formula | `Slider` + `Plot` bound to the data model |
| Discrete steps, ordering, algorithm walk-through | `FramePlayer` |
| Input or approval the user must give | form components + one submit/approve button |

**No surface** for: a single fact, a definition, yes/no, a greeting, a one-or-two-sentence explanation, code, diffs, logs, paths. Numbers a surface already shows are not repeated in prose.

The always-on prompt covers authoring rules. Look up unfamiliar names with `a2ui_catalog`, for example `{"components":["Slider","Plot"],"functions":["compute"]}`. Use `{"detail":"index"}` to browse names or `{"recipes":["slider-plot"]}` for a complete example.

## Design decision: one call, one self-contained snapshot

**One tool call, one self-contained UI snapshot.**

Each `a2ui` call produces one card that contains only that call's messages. **Updating an earlier card from a later call is deliberately unsupported** — a later turn cannot rewrite a surface that already appeared. The UI therefore sits in the transcript as a record, needs no cross-turn state, and replays predictably.

A2UI incremental messages still work: `createSurface → updateComponents → updateDataModel` **within one call** (including delete-then-create) compose correctly.

When a changed interface really must be shown, send a complete `createSurface` (components plus `dataModel`): the old card stays as it was and the new card shows the new state.

The cost is one extra card per change; the benefit is predictable replay and no cross-turn state.

## Interaction: local first

| Interaction | Behaviour |
|---|---|
| Chart hover | Bar / line / pie highlight the point and show an in-chart tooltip; the line chart adds a guide line and lists every series at that category; pie slices lift out and the centre shows that slice's value and share |
| Legend click | Shows/hides a series (local redraw) |
| Table header | Click to sort (asc, desc, off) with `aria-sort` |
| Tabs / sliders / animation | Switch, redraw, play/pause/step/speed — all local |
| `action.event` buttons | **Only these send a message and start a turn**; their hover text says so, and the prompt only allows them for an explicit submit/approve/refresh request |

The rule: anything the interface can do locally must not send a message. Only an `action.event` button or a form submit sends a normal user message, carrying the `context` resolved against the current data model.

Every component follows DSH's light/dark theme (`--dsw-alias-*` tokens), supports keyboard operation and ARIA labels; tables scroll horizontally and charts scale proportionally on narrow screens.

### Export data

After a card finishes rendering, use **CSV** or **JSON** beneath a table or chart. Exports use the current resolved data and preserve source order, zeroes, and numeric precision. Tables export all supplied rows for their declared columns, regardless of folding or sorting. Hiding a series or clipping an axis keeps the source data in the export. Function plots export samples evaluated with the current variables. Scatter and bubble plots retain their original coordinates and sizes.

CSV uses UTF-8 and leaves missing cells blank. Text that spreadsheet software might evaluate as a formula receives a protective prefix. Choose JSON to keep that text verbatim, distinguish empty strings from missing values, or preserve nested objects.

## Components

Default `catalogId` is `dsh-a2ui/catalog/v1` (everything below); the official basic catalog id is also accepted (first 18 only).

### Official basic catalog (18)

`Text`, `Image`, `Icon`, `Video`, `AudioPlayer`, `Row`, `Column`, `List`, `Card`, `Tabs`, `Modal`, `Divider`, `Button`, `TextField`, `CheckBox`, `ChoicePicker`, `Slider`, `DateTimeInput` — plus `checks` validation rules (`required`, `regex`, `length`, `numeric`, `email`) that disable the action button and show the message when they fail.

### Extension catalog (20)

| Component | Notes |
|---|---|
| `Table` | Column declarations + rows; number/currency/percent/date formatting, alignment, horizontal scroll, 40-row fold, search and filtering |
| `BarChart` | Grouped, stacked or horizontal bars, with optional error bars for vertical non-stacked bars |
| `ParetoChart` | Descending category bars with a cumulative share line |
| `RadarChart` | Compare profiles on a shared scoring scale |
| `Diagram` | Flowcharts and relationship diagrams with branches, loops, node highlighting, zoom, and JSON export |
| `SankeyChart` | Weighted flows with splits, merges, cross-column routes, and CSV/JSON export |
| `BoxPlot` | Compare sample distributions using medians, quartiles, whiskers and outliers |
| `Histogram` | Count observations across numeric intervals with an optional bin count |
| `LineChart` | Line, area, smooth curves, point markers |
| `PieChart` | Pie or donut with a percentage legend |
| `Stat` | KPI tile: value, unit, delta, trend colour |
| `Progress` | Progress bar with tone |
| `Plot` | Function, scatter and bubble plots with optional linear regression. Function plots can bind `variables` to the data model for local redraws |
| `FramePlayer` | Step animation (play/pause/step/reset/speed) over precomputed frames |
| `Heatmap` | Matrix heatmap with sequential and diverging scales, missing-cell markers, and two-axis scrolling |
| `Timeline` | Vertical timeline in input order with optional descriptions and statuses |
| `Section` | Lightweight content group with a title and optional description |
| `Box` / `Grid` | Theme-aware container and responsive grid |
| `Conditional` | Show or hide children based on a strict condition |

`Plot` expressions are evaluated by a **hand-written parser** that accepts only numbers, `x`, caller-supplied variables, `+ - * / ^ %`, parentheses and a closed set of math functions. Anything outside the whitelist fails to compile. No `eval`, no `new Function`.

A scatter series in `Plot` uses `kind: "scatter"` and `points`. Use `[x, y]` or `[x, y, size]` tuples, or `{x, y, label, size}` for labeled points. Point arrays can bind through `@path`. Add a nonnegative `size` to a point to encode a third metric as bubble area, and use `sizeLabel` for its name and units. Small positive bubbles have a minimum visible radius, zero uses a hollow circle, and points with no `size` appear as ordinary dots.

Set `regression: "linear"` on a scatter series to fit a straight line from its original X/Y data and display R² where defined. The segment stays within the sample X range and the plotted axes. The series legend toggles the points and fit together.

`ParetoChart` accepts `items: [{ "label": "Category", "value": 30 }]` or a bound array. It sorts nonnegative values in descending order and plots cumulative share on the right axis. Use `valueSuffix` to label the source unit. Hover or use the arrow keys to inspect categories and their cumulative shares. An all-zero total produces a message.

Ordinary and grouped vertical `BarChart` series support `errorBars: [{ "lower": 8, "upper": 14 }, null]` or a bound array. Provide one slot per category and use `null` for a bar without an interval. The absolute bounds must contain the bar value. Set `errorLabel` to the known interval meaning, such as “95% confidence interval”, to show it alongside the raw bounds in the tooltip.

`RadarChart` uses `axes: ["Speed", "Accuracy", "Stability"]` and `series: [{ "label": "Option A", "values": [80, 90, null] }]`. Supply 3–8 dimensions. Both the axis names and each series' values can bind to the data model. Every axis uses the same `min` and `max`, with a default range of 0–100. A `null` score leaves a gap. Hover, tap, or use the arrow keys to inspect raw scores for an axis. Use the legend to toggle series. Numbered axes keep full names readable in narrow layouts.

`BoxPlot` accepts `series: [{ "label": "Option A", "values": [1, 2, 3, 4, 20] }]`. Each group can bind its sample array. Quartiles use R-7 linear interpolation. The whiskers reach the furthest observations within 1.5 IQR of the quartiles, and observations beyond the fences are shown separately.

`Histogram` accepts `values: [0, 1, 1, 2]` or a bound array. Set `bins` (1–40) or omit it to use Sturges’ rule. Intervals include the lower bound and exclude the upper bound, except the final interval, which also includes its upper bound. Constant samples produce a single bin.

Both charts count real zeros and skip `null` when computing statistics. Export the source samples and computed summaries separately as CSV or JSON.

`Diagram` takes `nodes: [{ "id": "a", "label": "Start", "kind": "start" }, { "id": "b", "label": "Process", "kind": "step" }]` and `edges: [{ "from": "a", "to": "b", "label": "Next" }]`. Both arrays can bind to the data model. Set `mode` to `flow` or `relationship`, and `direction` to `TB` or `LR`. Relationship edges default to undirected, with a `directed` override per edge.

Select a node to highlight its neighbors and see its details in the toolbar. Select it again or click outside the plot to clear the highlight. Diagrams support keyboard selection, zoom, fit view, and JSON export. Each can contain up to 40 nodes, 100 edges, and 4 edges per node pair.

### In-card reactivity and layout

`compute` evaluates a finite scalar on read. For example, `{"@call":"compute","args":{"expression":"n * rate","variables":{"n":{"@path":"/n"},"rate":0.02}}}` can feed a Stat, Progress, Plot variable, or the value of `formatNumber` or `formatCurrency`. Variables can bind to the current model or use nested calls.

`Conditional.when` accepts a boolean binding, comparisons such as `{ "op": "gt", "left": ..., "right": ... }` and logical combinations. Only a true result mounts its children. Bound values survive hiding.

`Grid` takes `columns: 1–4` and reduces the column count as the container narrows. `Box` offers controlled direction, alignment, spacing and theme treatments, with a transparent default. Use `Stat.appearance: "plain"` inside a group and Compact for small surfaces.

### Generation preferences

Open Plugins → Installed Plugins → dsh-a2ui from the DSH home screen. Select Generation preferences at the top of its details page to jump to the controls. Choose `economy`, `balanced` or `rich`. The `default` option follows legacy `autoRender`, with balanced behavior on a fresh setup. Charts, diagrams and timelines, computed values and conditions, forms, animation, table filters and downloads are individually enabled by default.

Saved preferences apply to new calls and the catalog. Sliders remain available for local interaction when forms are disabled. The download preference is saved with each new UI, and past results replay with their original settings. When a running turn can be identified, an invalid call gets one repair attempt. A second failure closes A2UI generation for that turn and asks the model to finish in text.

### Table search and filtering

`Table` accepts objects keyed by column by default. Set `rowFormat: "array"` to use `rows: [["Basic", 85], ["Pro", null]]`. Provide one cell per declared column, in order, with `null` for missing cells. Both formats support bindings, sorting, filters and CSV / JSON export.

Opt in with `search: true` or `filters: [{ "column": "score", "kind": "range" }]`. Use `kind: "category"` to filter by a category. Select **Search** to apply the keyword and filters. Search, filtering and sorting use the first 500 rows. Filtered export includes all matches in current sort order, while complete export follows the source order.

### Sankey chart

`SankeyChart` takes `nodes: [{ "id": "a", "label": "Source" }, { "id": "b", "label": "Destination" }]` and `edges: [{ "from": "a", "to": "b", "value": 70 }]`. Each list can bind via `@path`. Use `unit` to describe the weight. Band thickness is proportional to value, including direct flows that skip columns. The chart accepts up to 32 nodes and 64 edges, with nonnegative weights and acyclic connections. Columns follow the longest positive-flow path, up to 32 columns. A 32-color palette assigns node colors by default, and an optional `color` accepts `#RGB` or `#RRGGBB`.

Bands use a gradient from their source to their target color. Where space permits, a band displays its share of the source node’s total outflow. Hover over any band for its endpoints, value, and share. Select a node to highlight its immediate flows and click outside to clear. Use arrow keys to inspect an item and Esc to clear. CSV contains the edge rows and JSON contains the source graph. Zero-weight edges remain in the exports.

### Bindings and functions

- Binding: `{"@path": "/json/pointer"}` (relative paths inside template items bind to the current row; a leading `/` is absolute).
- Function: `{"@call": "formatNumber", "args": {"value": {"@path": "/total"}, "decimals": 2}}`.
- Implemented official functions: `required`, `regex`, `length`, `numeric`, `email`, `formatString`, `formatNumber`, `formatCurrency`, `formatDate`, `pluralize`, `openUrl`, `and`, `or`, `not`, `@index`.
- `formatString` supports `${/path}`, `${formatNumber(value:/total, decimals:0)}`, `${'literal'}` and `\${` escaping.

## Sending an action back to the agent

Clicking an `action.event` button or submitting a form builds an A2UI 1.0 `action` message and sends a message starting with `[A2UI action]` through the **session's own Conversation service** as a normal queued user message. The payload carries `name`, `surfaceId`, `sourceComponentId`, `timestamp` and the `context` resolved against the current data model.

- **Native message path**: Host admission rules (running turn, queue limits, permissions) apply exactly as if the user had typed it; a surface cannot grant itself capabilities.
- Only `action.event` bothers the agent; `action.functionCall` (e.g. `openUrl`) runs in the browser.
- Replay never re-fires an action: it always takes a real click.

## Compatibility and protocol

| Item | Version |
|---|---|
| Verified on | **DSH 0.4.1-alpha.2**, **0.4.0-alpha.2**, **0.3.0-rc.1** (Windows Desktop's bundled Host and Web client) and **0.2.2-rc.5** (Web conversation regression) |
| `engines.dsh` | `>=0.2.2-rc.1 <0.3.0-0 \|\| >=0.3.0-rc.1 <0.4.0-0 \|\| >=0.4.0-alpha.2 <0.5.0-0` |
| A2UI protocol | **1.0** (`version: "1.0"`; v0.8/v0.9 payloads are rejected with a clear message) |
| Spec source | v1.0 zod schemas + basic catalog in `@a2ui/web_core@0.15.0` (Apache-2.0) |
| Node | ≥ 20 (build requires `typescript`) |
| Browser side | only `react`, provided by the Harness module table |

Validation and rendering are **independent implementations of the A2UI 1.0 schemas**, not a call into the official runtime validator; message types, component names, properties and function signatures follow the published definitions, and extensions are declared through the standard catalog mechanism (`catalogId`), not a private format.

**Why the official `@a2ui/react` renderer is not used:** its basic catalog has no Table/Chart/Progress/Select (the chart catalog is unpublished), it ships Material-style components and CSS that would clash with `--dsw-alias-*` theming, and it adds `zod` + `markdown-it` to a single-file client bundle. The protocol layer, validator and action channel are therefore reimplemented from the schemas; swapping in the official renderer would mean replacing `src/client/surface.tsx` only.

## Security

| Risk | Handling |
|---|---|
| Model-authored HTML/script | All text is a React text node; inline Markdown only produces `<strong>/<em>/<code>/<br>`; `dangerouslySetInnerHTML` does not exist in the bundle |
| Arbitrary code execution | No `eval` / `new Function`; `Plot` uses a whitelist arithmetic parser |
| Hostile URLs | `safeMediaUrl` admits only `http(s)` (plus `data:image/*;base64` for images); `javascript:`, `file:`, `data:text/html` are rejected; `openUrl` requires a user gesture |
| Unknown components/properties | Rejected at validation with a JSON path; the renderer additionally degrades to a readable placeholder instead of throwing |
| Oversized/deep/cyclic graphs | 32 messages, 300 components per message, 400 per surface, depth 64, 16K strings, 500 series points, 400 frames, 384K payload; cycle and duplicate-id detection |
| Expanded-size budget | Before rendering, expanded nodes and data units are estimated: one surface above 4000 nodes or 5000 units, or one call above 6000 / 6000, is rejected. Host and client share the estimator |
| Catastrophic regex | `regex` runs the specification's static safety check and rejects backreferences, lookbehind, named groups, `\p{...}`, `\cX` and inline flags; input is capped at 4096 code points and matching runs on a bounded evaluator |
| Deep JSON | `isJsonValue` is iterative and bounded at 128 levels, checked before serialization: an 11,000-level array is rejected instead of overflowing the stack |
| Hostile JSON Pointers | Path ≤ 1024 chars, ≤ 64 segments, array index ≤ 10000, no prototype segments, sparse writes refused, `-` append supported; a refused write is reported at `updateDataModel.path` |
| Privilege escalation | A surface can only ask the agent for work through a normal user message; files/commands/network still go through the agent's tools and approvals |
| Plugin isolation | Every registration is owned by `ctx.effect`; disabling removes the view, styles, dictionaries, tools and prompt section |

Trade-off: `Image` accepts `https://` URLs, so rendering causes a request to that host (no credentials, `referrerPolicy="no-referrer"`). For a fully offline setup, use `data:` images only.

## Design boundaries and known limitations

### Deliberately unsupported

- **Updating an earlier card from a later call**: see [Design decision](#design-decision-one-call-one-self-contained-snapshot).
- **`callRendererFunction` / `agentFunctionResponse`**: A2UI 1.0 bidirectional function calls need an agent→renderer reply channel between tool calls, which the tool model does not provide; sending them yields an explicit error.

### Known limitations

- **The streamed preview is an intermediate state**: during `preparing` only closed components are drawn, the whole graph is not validated and the card is not interactive; when the call reaches `start`/`result` the validated snapshot replaces it. If the prefix stops parsing the preview falls back to the skeleton and the Host still reports the precise error.
- **PTC / code mode**: `run_code` sub-calls render as nested rows without dedicated styling.
- **Media needs the network** except `data:` images.
- **Relative bindings inside template items are read-only**; editing requires an absolute `/...` path.
- **`regex` has a match work limit**: accepted patterns run on a bounded evaluator capped at 100,000 steps per match; hitting the cap returns `valid: false` (common shapes are unaffected).

## Architecture

```text
DeepSeek Agent
   │  a2ui({ messages, title })
   ▼
Host  ──  A2UI 1.0 schema validation (surface / component / property / binding / depth / quota)
   │      tool result { ok, surfaces, warnings }; a replay copy is kept in result meta
   ▼
Session log (tool/call + tool/result.meta | tool/ptc-dispatch)   ← single source of truth
   │
   ▼
Client ── tool.call.toolview(key="a2ui") + conversation.chat.turnTail
   │      1. read args (or meta)
   │      2. validate again + applyMessageBatch → SurfaceState
   │      3. render the component tree against a local data model
   ▼
Chat UI (multiple surfaces per card)
   │  click / submit
   ▼
conversation.send("[A2UI action] …")  →  current session → agent
```

Three implementation constraints:

1. **The UI is the log.** One tool call is one snapshot; the renderer folds only that call's messages. No private store, restore is a re-render.
2. **Validate twice, implement once.** `src/shared` is imported by both halves, so "server accepts, browser crashes" cannot happen.
3. **Lightweight runtime.** The browser uses React from DSH and renders custom SVG charts offline. The Host uses Schemastery for native settings. Installing a v0.7 package fetches uncached Host dependencies from the selected registry.

Streaming recovery, fragment cache bounds, card hosting and copy claims are documented in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Development and tests

```bash
npm install --ignore-scripts     # Native settings dependency and development tools
npm run typecheck                # tsc --noEmit
npm run build                    # tsc + module linker → index.js, lib/**, client.js (written into the repo root)
npm test                         # all cases (node:test, in-process; includes the jsdom DOM cases)
npm run verify                   # pre-install bundle invariants
npm run render                   # real-React render check over in-repo fixtures (no network)
npm run pack:vendor              # regenerate vendor/dsh-a2ui-<version>.tgz
npm run all                      # all of the above
```

v0.7.3 passes 283 automated cases, 20 React render cases and 32 bundle checks. See the [test report](docs/TEST-REPORT.md) for the validation scope and the [changelog](CHANGELOG.md) for per-version changes.

`index.js`, `lib/**` and `client.js` are build artifacts committed to the repository so that `dsh plugin add github:` works without a build step; rerun `npm run build` and commit after changing `src/`. The build never deletes a file and does not use esbuild (the sandbox refuses its native service pipes).

## License and attribution

- This plugin: MIT (see [LICENSE](LICENSE)).
- A2UI specification, catalog ids and component/function names: A2UI project, Copyright 2024 Google LLC, Apache-2.0. No upstream source code is copied; the validator and renderer are independent implementations of the published schemas. See [NOTICE](NOTICE).
- The DSH integration uses public extension points only; no Harness source is modified or vendored.
