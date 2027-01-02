# Changelog

All notable changes to this plugin. Version numbers follow [SemVer](https://semver.org/); the
`engines.dsh` range declares which DeepSeek Harness releases can load the plugin. The test report records the runtime versions verified.

## 0.7.3

- Fix [#2](https://github.com/ChimeSky/dsh-a2ui/issues/2). Surfaces created inside `run_code` now appear at the end of the answer with the process panel closed, including on replay of existing sessions with complete data.
- Preserve sibling order, independent edits and submission state. Skip failed results and hidden trees while keeping successful children of failed programs.
- Refresh legacy snapshots with stable node keys and include nested calls in session diagnostics.

## 0.7.2 — 2026-12-26

- Support the DSH 0.4 series starting at 0.4.0-alpha.2, including later prereleases, stable releases, and 0.4.x patches, while retaining the existing DSH 0.2.x and 0.3.x compatibility ranges.
- Verified end to end on DSH 0.4.0-alpha.2 across host validation, live generation preferences, streaming previews, local interactions, data export, agent submissions, and history replay.

## 0.7.1 — 2026-12-12

- Support the DSH 0.3 series starting at 0.3.0-rc.1, including later release candidates and stable patches, while retaining the existing DSH 0.2.x compatibility range.
- Validate the browser client against React 19, including the generation preferences entry and chart DOM refs. The plugin continues to use React supplied by DSH.

## 0.7.0 — 2026-12-09

- Added targeted `a2ui_catalog` lookups for components, functions and validated recipes, plus a short index. The existing brief and full views remain available.
- Shortened always-on authoring guidance and made validation feedback more actionable with component names, grouped envelope errors and a minimal repair example.
- Added compact Table rows in declared column order and Plot point tuples for scatter and bubble series. Bindings, local interactions and CSV/JSON exports work with either representation.

- Added live generation preferences to the installed plugin detail page and synchronized the catalog, model guidance and Host validation with enabled capabilities. Limit failed A2UI calls to one repair in a running turn.

- Keep starting calls read-only until settlement and prevent duplicate submissions across shared views. Preserve calendar dates and explicit JSON action fields, align catalog hints with capability switches, and verify Host dependency resolution on install.

## 0.6.0 — 2026-12-02

- Added scalar `compute` calls and tri-state `Conditional` display within the extension catalog.
- Added opt-in table search with a Search button, theme-aware category menus, range filters and filtered CSV/JSON export. Draft and applied filters survive the handover from the process row to the turn tail.
- Added responsive `Grid`, theme-aware `Box` and a plain presentation for `Stat`.
- Added `SankeyChart` with weighted bands, endpoint colors, flow shares and CSV/JSON exports.
- Fixed table expansion across the process-row handover and sorting with mixed or missing cells. Numeric values and text sort in separate groups. Missing cells stay last.
- Fixed empty weighted conditionals reserving layout space, aligned calculation nesting validation with the renderer, and kept progress readouts within the accessible range.
- Updated validation feedback to request at most one repair attempt per turn.

## 0.5.0 — 2026-12-01

### Added

- CSV and JSON exports for rendered tables, charts, timelines and animation frames. Exports preserve source order and data hidden by legend toggles or chart bounds. Function plots export samples for the current variable values.
- `BoxPlot` and `Histogram` with separate exports for raw samples and summaries.
- `Diagram` for flowcharts and relationships, with keyboard interaction, node highlighting, zoom, fit-to-view and JSON export.

### Fixed

- Preserved positional gaps and zero values in categorical charts, including bound line chart categories.
- Clipped line and area geometry at fixed Y bounds and stabilized plot coordinates and pie shares for extreme finite values.
- Adjusted diagram fit to the available height and let wheel scrolling continue in the conversation at a diagram edge.
- Compared the full installed package manifest and accepted Windows line-ending conversions in GitHub installs while retaining exact archive checks.

## 0.4.0 — 2026-11-24

### Added

- Compact presentation for individual charts and short content blocks, plus the lightweight `Section` component.
- `Heatmap` with sequential and diverging scales and `Timeline` with event statuses.
- Scatter series with data binding, legend toggles and keyboard inspection in `Plot`, with optional bubble sizes and per-series linear regression.
- `ParetoChart`, optional error bars on vertical non-stacked `BarChart` series, and `RadarChart` with a shared score scale.

### Fixed

- Scatter plots show valid endpoints, and chart focus outlines are reserved for keyboard navigation. Fixed axes support steady slider-driven redraws.
- Heatmap tooltips follow the pointer and clear as it leaves a cell. The scrollable cells fade at the horizontal and vertical header boundaries.
- Refined plot segments at domain boundaries, small-value tick labels, line-chart tooltip wrapping, and long radar labels in narrow layouts.
- The local installer validates its archive before invoking DSH and checks every packaged runtime file against the build.

## 0.3.1 — 2026-11-18

### Fixed

- Streaming previews now wait for a complete `updateDataModel` message before applying writes, preventing brief empty content when paths or container values are still arriving.
- Line charts preserve category alignment for missing values and real zeros, breaking line and area segments at gaps instead of shifting or bridging values.
- Calls without a title now return lossless presentation metadata.
- FramePlayer gives bars a definite plot height, caps their width, and uses a theme-tinted default color.
- Plot reports an invalid x-axis range when `xMin` is greater than or equal to `xMax`.
- Tables disclose when the display limit omits rows from the supplied data.
- Bar charts leave gaps for missing values while preserving category alignment and real zeros.
- Failed calls appear once in the process row with expandable diagnostics. The turn tail still shows successful cards and omits an empty container.
- `Row` and `Column` accept the CSS spellings of `justify`. Using `Text.usageHint` now produces guidance to use the A2UI 1.0 `variant` field.

### Documentation

- `a2ui_catalog` explains layout weights, table display limits, and chart value alignment, with minimal Table, Text, and weighted Row examples.

## 0.3.0 — 2026-11-15

Progressive streaming release. The card is now drawn **while** the model is still writing the tool
arguments, instead of appearing all at once when the arguments finish.

### Added

- **Progressive streaming render.** A call in the `preparing` stage is drawn from the argument
  fragments that have already *closed*: finished messages and finished components are folded with
  the same `applyMessageBatch` the settled snapshot uses, so a surface grows instead of being
  rebuilt. Components that are referenced but have not arrived render as skeleton placeholders
  rather than "missing child" errors, and nothing is drawn before `root` exists (no empty card
  flash).
- **Session-scoped fragment observation.** A preparing card reads its own tool
  fragments from the event window of the already-open Session. It responds to
  window replacement and cancellation even when no tool result follows.
- **`src/shared/partial-json.ts`** — a recovery scanner that only ever returns values whose own
  slice `JSON.parse` accepts, with a nesting bound (128), a scan cap (512 KiB) and an explicit
  `invalid` answer for a prefix it cannot follow.
- **`src/shared/stream.ts`** — the streaming fold: per-component structural checks, the same render
  budget as the settled path, and a `stopped` flag for a prefix that must not be drawn.

### Behaviour

- The preview is **not interactive**: the card is `pointer-events: none` with `aria-busy`, and
  submit/write paths are disabled until the call settles and its payload passes Host validation.
- Nothing about authority changed: `validateToolArguments` still decides what may render and
  reports the precise error. A preview that hits malformed syntax or the render budget stops and
  falls back to the skeleton.
- Bounds: 262,144 UTF-16 code units per preview and 32 cache entries totaling
  up to 1,048,576 UTF-16 code units. The recovery scanner remains bounded.

### Tests

- 26 cases in `tests/streaming.test.mjs` cover partial recovery, component and
  message validation, the official incremental payload, per-Surface and per-call
  budgets, window replacement, cancellation, cache bounds, and Session isolation.
- 6 real-React render cases cover preparing and final results, including previewing
  all four rows of the official incremental sample.
- A DOM case delivers two nonempty fragments through the Session binding, verifies
  cancellation and replacement, then checks the same mounted card as it becomes
  interactive.
- 3 bundle invariants cover transient withdrawal, fragment reading, and the
  recovery bound.

### Fixed (review pass)

- **Cancelled or replaced windows kept stale previews.** A Session's event
  window now drives its preview. Equal event sequence numbers are ignored,
  replaced windows rebuild the prefix, and attempt settlement clears it.
- **Different Sessions could overwrite the same call ID.** Each preview follows
  its own Session binding and call. Foreign tools' fragments are skipped.
- **Incremental Surfaces lost their initial data.** A valid create is retained
  even if the root arrives later. Confirmed unsupported message versions are
  skipped during preview.
- **A closed component was not validated.** `{"id":"root","component":"Tabs",
  "tabs":[null]}` was accepted by the preview and threw while rendering. Closed
  components now go through the settled path's own property validation
  (`checkComponentAlone`), so an illegal component is dropped, an illegal root
  falls back to the skeleton, and the same payload still produces the original
  validation error once settled.
- **The aggregate budget was not enforced.** Two surfaces of 3,501 nodes each
  passed the preview (7,002 in total) while the settled path rejects the call at
  6,000. The preview now accumulates expanded nodes and data units across the
  call against the same `LIMITS`, keeps the surfaces that already fit, and skips
  a surface over its own budget; message, surface and component counts are
  enforced too.
- **The preview was reachable from the keyboard.** `pointer-events: none` stops
  the mouse only, so Tab still entered a preview's tab strip. The preview body is
  `inert` now (set through the DOM, so it works on React 18 and 19), and a DOM
  test asserts the attribute is present while generating and gone once settled.
- **Preview failures could blank the slot.** A preview-only error boundary shows
  the skeleton instead; it is deliberately scoped to the preview so a settled
  card still surfaces its own errors.

## 0.2.1 — 2026-11-13

### Fixed

- **Bar chart tooltip placement.** The hover tooltip is now an HTML overlay anchored to the hovered
  bar and clamped to the plot area, so long labels and narrow cards no longer push it outside the
  chart or into the axis labels; it also clears when a series is hidden from the legend. Grouped,
  stacked and horizontal bars are covered by DOM tests that mock the layout geometry.

## 0.2.0 — 2026-11-13

Correctness and safety release. It aligns the renderer and the validator with the published A2UI
1.0 specification (all 43 official catalog examples now pass), removes every file deletion from the
build, and replaces the unbounded regex path with a bounded evaluator.

### Fixed

- **Same-call message folding.** `createSurface → updateComponents → updateDataModel` inside one
  tool call now composes; previously each message was folded against the state from *before* the
  call, so in-call updates and data writes were silently dropped. Deleting and re-creating a
  surface in one call now reports `deleted: false` and leaves no stale components behind.
- **Template scope.** Components nested inside a repeated template row resolve relative paths
  against that row (the official `00_incremental` example rendered empty labels with four
  "Book now" buttons); a row's button carries its own row values in the action `context`.
- **Official field aliases.** `@checks`, `@catalogId`, `@accessibility` and `@metadata` normalize to
  their plain names; an alias and the plain name must agree, and a conflict is reported at the alias.
- **Refused data-model writes.** A write that cannot be applied (`{arr:[]}` + `/arr/500`) is reported
  at `/messages/<i>/updateDataModel/path` instead of being reported as a successful update.
- **Pure date fields.** A `date` control no longer shifts through the local time zone: `2026-11-13`
  stays the 13th in every zone, and stored values use UTC midnight so the round trip is stable.
- **Failed sends lock the form.** Only `sending`/`sent` disable inputs; after a rejected send
  (`QUEUE_FULL`) the user can fix the value and retry, and a double click queues one message.
- **Edits survive the card hand-over.** The process row and the turn tail now share one edit model
  and action state per `sessionId + callId + surfaceId`, so an edit made in the row is still there
  when the tail takes over.
- **Turn tail visibility and renamed tools.** Hidden calls no longer appear at the turn tail, and a
  custom `toolName` still renders there through `meta.kind === 'a2ui'`.
- **Bar charts.** The baseline is always visible (positive-only starts at 0, negative-only ends at 0,
  mixed contains 0), explicit `yMin`/`yMax` clip instead of overflowing, stacked positives and
  negatives accumulate separately, and the horizontal variant grows from the baseline both ways.
- **Plots.** `variables` accepts one binding for the whole coefficient object, and a curve that
  leaves the plotted domain breaks instead of drawing a line through a discontinuity (`1/x`).
- **Pie charts.** Slices beyond the visible cap are grouped into one "Other (N)" slice whose value
  is the sum of the remainder, so percentages still add up; the legend reports further entries.

### Security

- **Regex.** The `regex` function now implements the specification's dialect and static safety
  check (>256 code points, a bounded-above-1 quantifier over a subexpression with an unbounded one,
  an unbounded quantifier over alternatives that share a first character, adjacent unbounded
  quantifiers with overlapping character sets; lookbehind, backreferences, named groups,
  `\p{...}`, `\cX` and inline flags are rejected) and evaluates accepted patterns with a bounded
  work-list (100,000 steps per match) instead of handing the whole pattern to a backtracking engine.
  Lookahead is allowed again; `(?:ab){2}` and `([A-Z]){2}` match again.
- **Render budget.** Before any element is created the validator and the renderer estimate the
  expanded node count (templates multiply by data length) and data units (table rows + chart points
  + animation items + plot scatter points): one surface above 4000 nodes or 5000 units, or one call
  above 6000 nodes / 6000 units in total, is rejected.
- **Deep JSON.** `isJsonValue` is iterative and bounded at 128 levels and runs before serialization,
  so an 11,000-level array is rejected instead of overflowing the stack.
- **JSON Pointer limits.** Path ≤ 1024 characters, ≤ 64 segments, array index ≤ 10000; prototype
  segments and sparse writes are refused, `-` append is supported, and `~0`/`~1` still decode.

### Changed

- **Cross-call updates are separate cards.** One tool call renders one self-contained card; the
  system prompt and both READMEs now say so and point at a complete `createSurface` payload when a
  changed interface must be shown. Incremental messages are still accepted.
- **`catalogTool: false`** also removes the `a2ui_catalog` reference from the tool parameter
  description, not only from the prompt section.
- **Documentation.** Known limitations, the security table and the test report were rewritten with
  the measured numbers, and the pinned official examples live in `tests/fixtures/examples`.

### Build and tests

- **The build deletes nothing.** TypeScript now emits into memory; linking, the `lib/**` copy and the
  test harness are driven by that emit manifest, so a stale `lib/` file is reported by its full path
  instead of being removed (or silently reused).
- 130 automated cases (was 70), including 10 jsdom DOM cases that dispatch real clicks, typing and
  keyboard events, and all 43 official catalog examples; 11 real-React render cases.
- `react`, `react-dom` and `jsdom` are dev dependencies; CI runs `npm run render` as well.

### Known limitations

- A pattern that hits the match work limit returns `valid: false` with a message; a long input can
  therefore be reported as non-matching. Common shapes are unaffected (greedy-first evaluation).
- `sendDataModel` is accepted and validated but no full model is echoed back.
- `callRendererFunction` / `agentFunctionResponse` are rejected with an explanatory error.
- Media URLs make a network request when rendered (`referrerPolicy="no-referrer"` only affects the
  referrer).
- Relative bindings inside template items are read-only for edits.
- A custom `toolName` renders at the turn tail but not as a dedicated process row.

## 0.1.0 — 2026-11-12

First installable release: Host tools (`a2ui`, `a2ui_catalog`), the A2UI 1.0 validator, the inline
renderer for the 18 basic-catalog components plus 8 extensions (Table, BarChart, LineChart,
PieChart, Stat, Progress, Plot, FramePlayer), the local interaction loop and the action round trip.
