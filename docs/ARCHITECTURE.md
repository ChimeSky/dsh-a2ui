# dsh-a2ui — Architecture

This document holds the implementation details behind the README's product overview: how a tool call becomes a card, how the streaming preview is recovered, and which limits apply. User-facing behaviour and install instructions live in [README.md](../README.md).

## Layers

```text
DeepSeek Agent
   │  a2ui({ messages, title?, presentation? })
   ▼
Host  ──  A2UI 1.0 schema validation (surface / component / property / binding / depth / quota)
   │      tool result { ok, surfaces, warnings }; a replay copy is kept in result meta
   ▼
Session log (tool/call + tool/result.meta | tool/ptc-dispatch)   ← single source of truth
   │
   ▼
Client ── tool.call.toolview(key="a2ui") + conversation.chat.turnTail
   │      1. read args (or meta)
   │      2. validate again and reuse its folded SurfaceState
   │      3. render the component tree against a local data model
   ▼
Chat UI (multiple surfaces per card)
   │  click / submit
   ▼
conversation.send("[A2UI action] …")  →  current session → agent
```

- **Host** — registers `a2ui` and `a2ui_catalog`, injects the guidance section, validates the payload with the shared validator, and stores a replay copy in the tool result meta.
- **Session log** — source of truth for the authored snapshot. A bounded in-memory surface cache preserves local form edits, action status and table controls across the process-row and turn-tail views.
- **Client** — registers a `tool.call.toolview` view and a turn-tail view, renders the shared validator's folded state, and draws the component tree against a local (copy-on-write) data model.

## DSH 0.3 / 0.4 compatibility

DSH checks the bundle's `engines.dsh` before importing its Host or browser entry. The manifest retains the existing 0.2.x and 0.3.x ranges and accepts the 0.4 series from `0.4.0-alpha.2` through every version below `0.5.0-0`. DSH includes prereleases in matching. The test report records which runtimes were exercised end to end.

Both 0.3 and 0.4 route `ctx.tools.register` through a scoped tool registry. The native registry exposes `a2ui` and `a2ui_catalog` directly. The PTC registry exposes them inside `run_code`, the default Agent Mode path in DSH 0.4.1-alpha.2. The output projection still writes the same replay metadata. The tool view, turn-tail slot, session event window, Conversation service and package configuration slots continue to provide the interfaces A2UI uses. The browser build uses the React from DSH's module table, including React 19 in these releases. The plugin keeps both runtime versions in its peer range for earlier DSH releases.

## Validation pipeline

Both halves use the protocol checks in `src/shared/validate.ts`. The Host also applies the current generation preferences to new calls. Historical rendering applies the protocol checks to the saved snapshot.

1. Message envelope: version `1.0`, known message type, surface ids.
2. Component graph: known component, catalog membership, property schema, duplicate ids, cycles, depth.
3. Bindings and calls: JSON Pointer syntax, function names, argument shapes.
4. Resource limits: message count, components per message/surface, payload size, series points, frames.
5. Expanded budget: estimated rendered nodes and data units (templates multiply by data length) are counted before any element is created.
6. Safety: no HTML, no `eval`, URL admission, regex static safety check, iterative deep-JSON check.

A validation failure is reported with a JSON path. The renderer additionally degrades unknown or invalid content to a readable placeholder rather than throwing.

## Composition and reactivity

`compute` enters through the shared binding resolver. It parses only a literal arithmetic expression, resolves declared variables in the current model and template scope, and returns a finite scalar. The bounded cache stores compiled formulas; no derived results are written to the Data Model. Extension calls are validated in both the settled path and the streaming component checks.

`Conditional` distinguishes true, false and indeterminate values. The renderer mounts children only for true; shared graph validation and resource estimation traverse the referenced children for every condition. Individual bound edits remain in the surface model, while table filters and sorting remain in the bounded view-state cache.

The table pipeline applies the 500-row display limit, submitted search and filters, sorting, then display folding. The view-state cache keeps draft filters, applied filters, sorting and expansion through the process-row to turn-tail handover. Filtered export uses the sorted matches before folding. Complete export reads the source rows directly.

## Surface folding

`applyMessageBatch` folds `createSurface`, `updateComponents`, `updateDataModel` and `deleteSurface` in order. The settled card and the streaming preview use the same folding function; the difference is only which prefix of messages is passed in.

Within one call the folds compose (including delete-then-create). Across calls they do not: each card is a snapshot of its own call.

## Progressive streaming

During the `preparing` stage the model is still writing the tool arguments, so the complete JSON does not exist yet. Since v0.3.0 the card grows from the fragments that have already closed:

1. **Read each Session's event window.** A preparing card subscribes to the already-open Session binding and reads its own `tool-call-delta` fragments. Each Session has its own event window, so two calls with the same ID in different Sessions stay separate.
2. **Collect only calls the host names `a2ui`.** The first fragment of a call carries its tool name; anything else is ignored outright, and a name-less fragment is only appended to a call that is already identified, so another tool's arguments never enter the cache.
3. **Recover only what closed.** The recovery scanner (`src/shared/partial-json.ts`) walks the prefix and returns only values whose own slice `JSON.parse` accepts: finished messages, finished components. A half-written component is dropped, so the preview never shows half a component or invents data.
4. **Keep the Surface and its data until the root arrives.** The preview and settled result share `applyMessageBatch`. A `createSurface` can be followed by data and component updates; the preview draws the accumulated data as soon as the root is ready. Messages with an explicit unsupported version are skipped.
5. **Validate closed components.** The preview uses the settled validator's component type, catalog, property and alias checks. It skips invalid components and shows the skeleton when the remaining Surface cannot be drawn.
6. **Absence is a placeholder.** A child that is referenced but has not arrived renders as a skeleton, never as a "missing child" error.
7. **The preview body is `inert`.** Keyboard, pointer, submit and write interactions are disabled while the card is preparing. The normal card restores its usual focus and interaction behaviour.
8. **Release withdrawn fragments.** A window replacement recomputes the prefix. Settling or cancelling a call clears its prefix, and unmounting the card releases its subscription.

Bounds and stop conditions:

| Limit | Value / behaviour |
|---|---|
| Retained argument text per preview | 262,144 UTF-16 code units, truncated beyond that |
| Cache entries / total size | 32 / 1,048,576 UTF-16 code units, oldest evicted first |
| Characters scanned per frame | 512 KiB |
| Recovered JSON nesting depth | 128 |
| Components per message / per surface | 300 / 400 (an over-limit intermediate is not drawn; the settled result decides) |
| Expanded nodes / data units per call | 6,000 / 6,000 (the same limits as the settled path); beyond that the surfaces that already fit are kept |
| Malformed prefix | Preview stops and falls back to the skeleton; the Host still reports the precise error |
| One surface over its own budget | That surface is skipped; the others keep previewing |

The preview changes no authority: whether a payload may render, and what is wrong with it, is still decided by `validateToolArguments` on the Host. Streaming only replaces *waiting* with *appearing*. Because `assistant/live-chunk` is a transient event, reopening a session always renders the validated cards.

## Card hosting and copy claims

The card has two hosts:

- **Turn tail** (`conversation.chat.turnTail`), rendered after the turn's answer in the main flow and never folded with the process area.
- **Process row** (`tool.call.toolview`), used while the tool is still running and as the fallback.

The turn tail walks each visible tool node's `root` and `subCalls` in display order. Its inputs are the per-turn location index or the legacy transcript order. The turn observable signals changes but also includes hidden nodes, so it cannot determine visibility on its own. Child IDs preserve the identity of process-row views even when the parent program is collapsed. Each result has its own failure status. A failed parent can still contain successful children. Traversal stops at DSH's projection depth of 256 and tracks visited references. Duplicate call IDs keep their first position with settled results taking priority over previews.

They coordinate through **copy claims**: while the tail copy is mounted it claims the call and the process row collapses to a one-line pointer; the moment the tail copy unmounts for any reason (paging, a new turn, an aborted turn) the claim is released and the process row restores the full card. The interface therefore degrades to an expandable row instead of vanishing.

A custom `toolName` still renders at the turn tail (matched through `meta.kind === 'a2ui'`), but the process row falls back to a generic tool row.

The optional tool argument `presentation: "compact"` shows the surface without its outer card chrome. An explicit title is still shown. Put `presentation` before `messages` so the preview can use the chosen style as soon as the first component arrives. The Host saves the style in result meta alongside the messages so history uses the same presentation. An omitted style uses the regular card.

`Section` belongs to the extension catalog and uses the existing child-list shape. A scatter-only `Plot` can infer both X bounds from the input points. Scatter series can supply a point array or bind one with `@path`; the fold checks resolved arrays against the same point shape and size limit as literal arrays.

`Heatmap` validates the resolved row labels, column labels and matrix together. Each cell counts toward the render budget, including missing cells. `Timeline` checks the resolved event list, counts each entry and renders its original date or stage text in input order. Both can wait for an unresolved binding during the progressive preview. A settled payload must supply the data.

## Configuration

| Config | Default | Meaning |
|---|---|---|
| `autoRender` | `true` | `false` switches to "only when requested or clearly needed", tightening both the prompt and the tool description |
| `catalogTool` | `true` | register the `a2ui_catalog` reference tool |
| `sectionOrder` | `120` | order of the prompt section |
| `muteSection` | `false` | drop the prompt section entirely (tools stay) |
| `toolName` | `a2ui` | not recommended: the inline process row registers under this name |

## Build and test pipeline

- `tools/build.mjs` compiles `src/**` with the TypeScript compiler API in-process (no esbuild: its native service needs pipes the Windows sandbox refuses), links the browser half into one `client.js`, and copies the Host ESM files into `lib/**`. It never deletes files; stale files are reported by path.
- `tools/run-tests.mjs` loads the test files into one process (no per-file child process). The suite includes protocol, unit, integration, acceptance, DOM (jsdom), streaming and limit cases.
- `tools/render-check.mjs` renders the shipped bundle with real React against the pinned official examples and synthetic cases.
- `tools/verify-bundle.mjs` checks the installable bundle invariants; `tools/verify-fresh-home.mjs` installs it into a throwaway DSH home and checks layout, bundle toggle and version skew.
