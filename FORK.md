# Fork notes — revived `@dsh-tui/dsh-tui`

This is a maintained fork of **`@dsh-tui/dsh-tui` v0.1.2** (`github.com/dsh-tui/dsh-tui`), itself the
MIT-licensed republish of the **original first-party `@deepseek-ai/dsh-tui`** recovered from the
deepseek-harness repository history (see `LICENSE`). DeepSeek later dropped the terminal TUI from the
monorepo in favor of the web UI; this line revives the terminal front-door.

## Why this fork exists

The community successor `@deepseek-harness-tui/dsh-tui` (a pi-Ink port) changed `/model` swaps to **fork the
session** on every switch (pi-agent-core `Session Tree` semantics). That is incompatible with dsh-core /
Olympus, whose model swap is **in-place** (`session.selectModel` / a `ModelSelectionRef` mutation, same
session continues). This fork keeps the original's dsh-core-native **in-place** model selection
(`src/chat/model-command.ts`: `agent.model.select()` on the same session, "New steps will use it", no
fork/reseed) and is an
**in-process cordis `--profile` bundle** — so it composes with a launcher's `--patch` overlays natively.

## dsh 0.3.0-rc.4 line, pi-tui 1.11.0 (2026-12-23)

Peers move to the 0.3.0-rc.4 lockstep: every `@deepseek-ai/dsh*` peer, devDep and `overrides` value is exact
`0.3.0-rc.4`; the vendor peers take `cordis ~4.2.1`, `cordis-plugin-loader ~1.2.1`, `schemastery ~3.20.1`, exact in
devDeps and `overrides`. `@earendil-works/pi-tui` 1.5.0 → 1.11.0; `marked` stays 18.0.11 (one copy). The lock is a
fresh resolve. Foundry cycle `dep-bump-2612-20261222-f10c`. Changes, each proven by `tsc` + tests:
- **API reshapes.** `subagents.ts` reads ownership through `ctx.subagents.rootOf` and the direct-child catalog from
  the live main session's `subagentCatalog` projection (`isOwnedBy`/`listChildren` are gone). `resume.ts` reads titles
  from `getProjectionsFromCache`, else folds the log (a cold scan no longer warms the cache). cordis 4.2 renames:
  `Impl.ctx.fiber`, `ctx[Context.root]`.
- **The TUI starts its own agent.** 0.3's agent-loop ignores its `agents` config, so `mountTui` creates
  (`ctx.agents.create`) or resumes (`ctx.agents.resume`) the root agent itself, as upstream `dsh-headless` does, with a
  startup signal that plugin disposal aborts; the model-switch notice installs in `setup`. Same identity rules, same
  failure line, exit 1. `cordis.patch.yml` drops its `agent-loop` row.
- **Model picks are durable per session.** `/model` calls `agent.model.select()`, which records `model/selection`; a
  resume continues with the pick. The host-default seed writes the root agent's live options only when nothing is
  recorded and never calls `select()`. A message with `@session` references and no model at all is refused locally
  ("No model selected; choose one with /model.") with the input restored, since 0.3's `prepare` needs a route.
- **Terminal approval answerer** (`src/chat/approval.ts`). 0.3 asks for tool and sandbox-escalation approval on the
  `approval/request` waterfall. The TUI claims each request and shows one dialog at a time through the overlay
  manager. Focus starts on Reject; the only grant is a focus move then Enter on "Allow once"; Esc rejects; a withdrawn
  request is `cancelled`; shutdown or an overlay failure is `unavailable`. Esc on an active dialog never cancels the
  running turn (`composerAction`'s modal guard).
- **L-248.** `composerAction` drops key releases, so a kitty Esc release no longer cancels a turn; the hint row copies
  `super.render` before writing row 0.
- **`dep_decisions.toml`** drops the nine 0.2.1-rc.5 rows (undici, zod: gone from the lock) and records picomatch 4.0.7
  GHSA-fc5q-39xc-vjpf (withdrawn upstream; dev-only) as `not_affected` (record:
  `cycles/dep-bump-2612-20261222-f10c/exposure.md`).

- **Boot fix.** The first cut died at `createTuiChat` on a real dsh 0.3 launch, which the mocked suite never reached.
  `inject` now declares `sessionProjections`: the child list and `/resume`'s cached title read it, and cordis 4.2
  throws `cannot get property "sessionProjections" without inject` otherwise. `requestRender` also defers any render
  asked for during construction (the subagent switcher refreshes in its constructor) until the controllers exist, then
  runs it once. `test/inject-declared.test.ts` fails on any `ctx.<service>` read outside `inject`, the cordis built-ins
  and the package's own services. `test/boot.e2e.test.ts` (set `DSH_BIN` to a dsh 0.3 launcher; it skips otherwise)
  packs the tree, installs it into a scratch `DSH_HOME` and boots `dsh --profile tui` under a pty twice: to the prompt
  and Ctrl+D, then `/resume` over the first session.

`lib/` rebuilds byte-identically (`npm ci --ignore-scripts && npm run build`); `sha256(lib/index.js)` = `42160bd2…`.
vitest 200/200 with `DSH_BIN` set (198 passed and 2 skipped without it).

## dsh 0.2.1-rc.5 line, pi-tui 1.5.0 (2026-11-04)

Peers move to the 0.2.1-rc.5 lockstep: every `@deepseek-ai/dsh*` peer, devDep and `overrides` value is exact
`0.2.1-rc.5`; the vendor peers take upstream's tilde ranges (`cordis ~4.0.5`, `cordis-plugin-loader ~1.0.6`,
`schemastery ~3.18.5`), exact in devDeps and `overrides`. `@earendil-works/pi-tui` 0.86.1 → 1.5.0 and `marked`
18.0.5 → 18.0.11 (pi-tui's own pin; tsdown keeps `marked` external, so the bundle would otherwise run pi-tui against
the older copy). The lock is a fresh resolve. Changes, each proven by `tsc` + tests:
- **The invariant companion is gone.** dsh 0.2 drops `@deepseek-ai/dsh-invariants`; the type-only no-op companion
  (`src/invariant.ts`, the `./invariant` export, its tsdown entry, `lib/invariant.js`, `lib/types/invariant.d.ts{,.map}`)
  and the peer are removed. tsdown now emits three entries.
- **`external` catalog rows** (`SubagentCatalogEntry` v2: an external execution with no local child session):
  `catalogEntries` maps them to the existing `unsupported` diagnostic row, as it does an unknown mode.
- **Home/End are the editor's upstream.** pi-tui 1.5.0 binds `tui.altScreen.top`/`bottom` to `ctrl+home`/`ctrl+end`
  and the editor no longer binds those chords, so the B3 collision is gone; `freeEditorHomeEnd` and its call are
  deleted (keeping it would leave viewport top/bottom bound to nothing). `test/layout.test.ts` pins upstream's split.
- pi-tui 1.5.0 adds `marked-cjk-friendly` (bundled with pi-tui). The SGR reset after `preserveScreen` stays (pi-tui
  still skips it). `ProcessTerminal` now also queries OSC 7501 unless `PI_PROGRAM_STATUS` is set; left at default.
- **`dep_decisions.toml`** records the lock's nine advisory rows (undici 8.11.2, zod 4.4.3, pinned exactly inside
  dsh) as `not_affected` for this dev/test install; runtime exposure is the host's tree, decided in Foundry
  (record: `cycles/dep-bump-20261104-a9a2/exposure.md`).

`lib/` rebuilds byte-identically (`npm ci && npm run build`); `sha256(lib/index.js)` = `33ec7d8c…`. vitest
164/164.

## dsh 0.1.7-rc.2 line (2026-09-24)

Peers move to the 0.1.7-rc.2 lockstep: every `@deepseek-ai/dsh*` peer is exact `0.1.7-rc.2` (dsh's startup
compatibility check skips a plugin whose dsh peer does not match, so a mismatched host never half-loads it);
the vendor peers take upstream's own tilde ranges (`cordis ~4.0.4`, `cordis-plugin-loader ~1.0.5`,
`schemastery ~3.18.4`). devDeps and `overrides` are exact. API adaptations, each proven by `tsc` + tests:
- **Tool results are `role:'tool'` messages** (session format V4): a `tool/result` carries its content and
  `isError` on the message itself; the nested `tool-result` content block is gone (`transcript.ts`, `content.ts`).
- **`listChildren` returns raw catalog entries** (`SubagentCatalogEntry`): `catalogEntries` maps them to the
  picker's child rows, an unknown mode to an `unsupported` diagnostic, as upstream's `listDescendants` does.
- **`cachedSnapshot(meta, keys?)`** drops the inherited-count argument; the resume scan asks for `['title']`.
- **`agent/created` is serial and awaited**; the listener returns `undefined` explicitly.
- **`developer/message`** (harness notices such as tool-registry additions/removals) renders as a context card
  in the main and child transcripts, as upstream's chat UI presents it.
`snapshotEvents` (deprecated upstream, still present) is kept. pi-tui stays at 0.86.1. The bundle's
`system-prompt` row is removed: it set `persona`, a key dsh-system-prompt has not had since 0.1.5
(`personaPrefix`/`personaSuffix`), so it never reached the prompt; removing it keeps the effective prompt unchanged.

## pi-tui 0.85 capability adoption (2026-09-09) — alt-screen + scroll + mouse + LaTeX

Adopts the 0.85 capabilities the pinned pi-tui 0.85.1 exposes (previously bumped-but-unused). Version →
`0.1.5-revive.0`.

- **Alternate-screen renderer** (`src/index.ts`, `src/chat/layout.ts`): swapped `TuiMainScreen` →
  `TuiAltScreen({mouse:true, wheelScrollLines:3, copyOnSelect:true})`. The TUI now owns a full-screen,
  self-scrolling, mouse-aware viewport (wheel scroll, drag-select/copy, transcript search) instead of relying
  on the terminal's native scrollback. `setClearOnShrink` dropped — it is read only by `TuiMainScreen`, never
  by `TuiAltScreen`.
- **`setLayoutRoot` tree** (`src/chat/layout.ts` `buildTuiLayout`): the flat `ui.addChild(...)` stack became a
  single `VStack`. Flow content (header, transcript, spacer, todo, compaction) lives in the SOLE primary
  `ScrollView` (`follow:'end'`); the live input surface (prompt, inline-modal mount, editor) is pinned. The
  scroll region is the only grow+shrink entry; pinned entries are `shrink:0` so a long transcript can never
  clip the editor/prompt/modal. `chat` stays transcript-only (todo/compaction are separate `scrollBody`
  siblings), so its in-place `children` mutations keep their index meaning.
- **Home/End belong to the editor** (`freeEditorHomeEnd`; superseded by pi-tui 1.5.0's own split and
  deleted on the dsh 0.2.1-rc.5 line): `TuiAltScreen` registers its viewport input
  listener in its ctor, and `TuiBase.handleTerminalInput` runs listeners before the focused component — so the
  default `tui.altScreen.top`/`bottom` (= `home`/`end`) would steal the editor's line-start/line-end. They are
  unbound (merge-preserving); PageUp/PageDown/wheel still scroll. ctrl+home/ctrl+end are also editor-bound, so
  unbinding — not remapping — is the only conflict-free fix.
- **Clean stop semantics**: every `ui.stop()` (shutdown, start-failure abort, resume handoff) passes
  `{preserveScreen:true}` — the default stop dumps the ENTIRE rendered transcript into the shell's normal
  buffer (`ScrollView.render` is unclipped), and the launcher already captures the session, so the dump is
  suppressed. **The two shell-return sites (shutdown, start-failure) then emit `\x1b[0m`**: `preserveScreen`
  is pi-tui's hand-off-to-successor path and skips the SGR reset, and `\x1b[?1049l` does not restore graphic
  rendition across the buffer switch — so without it the alt-screen's themed background leaks into the shell
  as a black band (attended-live-verify catch, 2026-09-09). `stop()` already restores mouse/autowrap/
  bracketed-paste/kitty/cursor/raw and disables `?2031`; SGR is the sole residual. Resume keeps bare
  `preserveScreen` (the re-exec'd successor repaints).
- **LaTeX renders via the platform** — pi-tui 0.85.1's `Markdown` component already tokenizes/renders LaTeX by
  default (`renderLatex ?? raw` fallback; code/currency/env-var guards built in), and the transcript adds no
  `renderLatex:false` override. NO custom scanner is added; the exported `assistantTextMarkdown` helper is the
  transcript's render seam, and `test/latex.test.ts` drives it (the SHIPPED construction) to pin the floor:
  math renders to Unicode, unsupported falls back to the COMPLETE raw source, currency/env/inline+fenced code
  stay literal.
- **Deferred**: multi-pane (VStack/HStack) layout — revisit once this ships and a concrete layout need exists.

`lib/` rebuilds byte-identically (`npm ci && npm run build`); `sha256(lib/index.js)` = `418dc631…`. vitest
27/27 (editor 10, layout 7, latex 10 — exact-equality render/floor gates). Attended live-verify gates the merge.

## Resume-hint made a config seam (2026-09-09, `v0.1.6-revive.0`)

The exit "how to resume" line was hard-coded in `src/startup.ts`
(`ctx.provide('tuiGoodbyeMessage', 'To resume this session: dsh --profile tui --resume=<id>')`), which is
correct ONLY for a stock deployment (default `DSH_HOME`, default `session-persistence-jsonl` root). A custom
launcher with a different `DSH_HOME`/session root printed a command that fails "session not found". Since this
fork is public, the hint now honors the fork's own stated design — the launcher owns the wording:

- New **top-level `Config.resumeHint`** (config.ts), a template string schema-defaulted to the stock
  `To resume this session: dsh --profile tui --resume={session}` — so stock output is byte-identical. `{session}`
  expands to the minted session id; an empty string suppresses the line. It sits beside `welcome`/`initialSkill`
  (launcher-facing `Config`-only fields), NOT in `TuiConfig`/`ResolvedTuiConfig` (no render-time consumer).
- New pure `formatResumeHint(template, sessionId)` (config.ts): interpolates `{session}`; returns nothing on an
  empty/absent template or an unminted session (`--help`). `src/index.ts` `apply` builds the exit line from it +
  `ctx.get('tuiStartup')?.sessionId`.
- **Retired** the `tuiGoodbyeMessage` cordis context key + `TUI_GOODBYE_MESSAGE_KEY` export (runtime.ts) and the
  hard-coded `startup.ts` provide — a launcher could never override the key anyway (startup double-provided it).
- **Env seam** (`cordis.patch.yml` `tui` row): `resumeHint: !!js process.env.DSH_TUI_RESUME_HINT ?? '<stock>'`
  — a launcher exports `DSH_TUI_RESUME_HINT` to its own command; unset ⇒ the stock command. An env seam, not a
  launcher `--patch` on the `tui` row: a tui-row `--patch` REPLACES the whole `config` block (verified via
  `--dump-config`), which would wipe `sessionId`/`showReasoning`/`maxToolOutputLines`. The `!!js` literal equals
  `DEFAULT_RESUME_HINT`; `test/resume-hint.test.ts` guards the two homes against drift.

New `lib/` baseline: `sha256(lib/index.js)` = `7a86e5a9…` (reproducible via `npm ci && npm run build`;
`cordis.patch.yml` ships as-is, not compiled in). vitest 36/36 (adds `test/resume-hint.test.ts`, 9). Attended
live-verify gates the merge.

## Changes vs upstream v0.1.2

- `package.json`: version → `0.1.3-revive.0`; widened all 25 `@deepseek-ai/dsh-*` peer ranges from
  `^0.1.0-rc.6` to `^0.1.0-rc.6 || ^0.1.1-rc.1` so they resolve against the current dsh-core `0.1.1-rc.2`
  (the upstream caret does not span prereleases across patch tuples — the same reason the pi TUI enumerates
  versions; verified with node-semver).

## Rebuildable-compatibility patch (2026-09-09) — supersedes the "static" note below

The revive shipped a prebuilt `lib/` but NOT a buildable source tree, and its `src` was NOT actually
compatible with the pinned base. This patch makes the fork rebuild deterministically against
`@deepseek-ai/*@0.1.1-rc.2`:

- **`ctx.commands.execute` arg fix** (`src/index.ts`): pinned `@deepseek-ai/dsh-commands@0.1.1-rc.2` is
  `execute(agentId, line, images, signal?)` (4 args); the revive passed 3 → `signal` undefined →
  `signal.aborted` threw on EVERY slash command. Now `execute(agent, text, [], controller.signal)`. The arg
  shape is enforced by `tsc` against the pinned `dsh-commands` types, so a regression is a build error.
- **Vendored Editor** (`src/vendor/editor.ts`): the revive's renderer is NOT self-contained — it extends
  `@earendil-works/pi-tui`'s `Editor`, and the frameless prompt-gutter model it uses came from a **pnpm-patched
  pi-tui 0.80.7 that was never published** (published 0.80.7 dropped `prompt`/`frame`/`setPrompt`). That patched
  Editor is now vendored (reconstructed as TS from this package's own MIT bundle), so the fork depends only on
  pi-tui 0.80.7's still-published primitives. See its header for KNOWN pre-existing (faithfully-carried) issues.
- **Committed build config the revive omitted**: `tsconfig.json` (`emitDeclarationOnly`+`declarationMap` →
  `lib/types`), `tsconfig.typecheck.json` (`noEmit` typecheck — TS rejects `--noEmit` with `emitDeclarationOnly`),
  `tsdown.config.ts` (4 ESM `.js` entries → `lib/`, bundle pi-tui, externalize `@deepseek-ai/*`). `npm run build`
  now cleans + regenerates `lib/` from `src/`.
- **Deterministic base pin**: `package.json` `overrides` + a committed `package-lock.json` (a fresh npm resolve
  floats the base off `0.1.1-rc.2`). Proven: a fresh clone + `npm ci` + `npm run build` regenerates `lib/`
  byte-identically.
- **Render regression tests** (`test/editor.test.ts`).

## Editor-hardening pass (2026-09-09, `v0.1.3-revive.2`)

Fixes the three pre-existing upstream editor defects the rebuildable-compat patch above carried faithfully as
recorded debt (all interactive-editor only; `src/vendor/editor.ts`, with a vitest regression per defect):

- **D1 — undo now snapshots paste metadata.** The undo stack stores an `UndoSnapshot` (`state` + `pastes` +
  `pasteCounter`), not bare `EditorState`, so `undo()` no longer restores a `[paste #N ...]` marker whose
  backing content was dropped (which `getExpandedText()` would then yield as the raw marker).
- **D2 — `handleBackspace` renumbers paste ids order-independently.** It rebuilds `this.pastes` from a
  snapshot, then rewrites marker ids in the text as a pure transform — a text-order walk can no longer
  overwrite a not-yet-read entry when markers appear in non-ascending id order.
- **D3 — the autocomplete request chain tolerates rejection.** A rejected/aborted provider call is caught at
  the serialized-chain boundary, so it neither poisons the next request (`await previousTask`) nor escapes as
  an unhandled rejection.

`lib/` is unchanged from `16a33a8` (byte-identical); this release adds only the version bump + these notes.

## pi-tui 0.85.1 bump (`v0.1.4-revive.0`)

Bumps the bundled `@earendil-works/pi-tui` devDep `0.80.7 → 0.85.1` (realigning onto the pi 0.85 line). The
migration surface is two edits, both in `src/index.ts`, proven by `tsc` against the pinned 0.85.1 types:

- **`TUI` → `TuiMainScreen`.** 0.85 made `TUI` an interface (was a concrete class); the instantiable
  regular-screen renderer is now `TuiMainScreen` (ctor `(terminal, showHardwareCursor?, logDirectory?)`, a
  superset of the prior 2-arg call). Every method used is preserved on the interface; `type TUI` imports
  (e.g. `src/chat/resume.ts`) stay valid.
- **`ui.setClearOnShrink(true)`.** 0.85.0 removed pi-tui's env-var defaults and flipped the `clearOnShrink`
  default `true → false`; the explicit call preserves the prior transcript shrink-clear behavior.

pi-tui 0.85.1's own deps (`get-east-asian-width` 1.6.0, `marked` 18.0.5) are unchanged from 0.80.7 and are
already this package's direct deps — no new transitive surface. The **vendored editor stays**: 0.85.1 still
ships `EditorOptions = {paddingX?, autocompleteMaxVisible?}` with no prompt/frame/`setPrompt`, so there is
nothing to un-vendor. New `lib/` baseline hash `83b6a071…` (bundled pi-tui changed — the byte-identical
invariant re-anchors here; a fresh `npm ci && npm run build` reproduces it). vitest 10/10. No pi-tui
capability (alt-screen, ScrollView, mouse, LaTeX, flex layout) is adopted in this release — that is separate
follow-on work.

This release also completes the `@brianynwu` rescope the npm publish (`0.1.3-revive.3`) left half-done: the
bundle's own `cordis.patch.yml` loader-entry imports (and the `@module` doc comments + README titles) still
named `@dsh-tui/dsh-tui`, so the cordis loader hit `ERR_MODULE_NOT_FOUND` once a consumer installed the
renamed package. They now name `@brianynwu/dsh-tui`. (Caught only at attended live-verify — typecheck and
vitest both passed; the baseline above is the post-fix bundle.)

## ~~Verified compatible with current dsh-core `0.1.1-rc.2` (static, 2026-09-08)~~ — SUPERSEDED

This earlier static review was INCOMPLETE and partly WRONG. It checked only the model-controller path and
claimed the "renderer is self-contained … no pi" — but the renderer extends `@earendil-works/pi-tui`'s
`Editor`, and a full typecheck against `0.1.1-rc.2` found the `commands.execute` skew it missed. The
rebuildable-compatibility patch above replaces it with a full typecheck + a byte-identical clean-room rebuild.

## Publish / identity (`v0.1.3-revive.3`)

Rescoped and published to npm as **`@brianynwu/dsh-tui`** (`0.1.3-revive.3`). The upstream name
`@dsh-tui/dsh-tui` is owned by another maintainer (`thomaslwang` on npm), so it cannot be republished
there — this line owns its own scope (`@brianynwu`, `publishConfig.access: public`). The `lib/` is
byte-identical to `v0.1.3-revive.2`; this release changes only the package identity (name + version) and
these notes. Foundry consumes the fork by git-SHA pin (rebuildable, live-verified) and does not depend on
the npm publish; the registry copy is for external/registry-based consumers.
