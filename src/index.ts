/**
 * Interactive pi-tui front door for DeepSeek Harness agents. It renders the
 * durable session transcript, drives one configured agent, and provides
 * keyboard-driven user-interaction dialogs without owning agent lifecycle.
 * @module @deepseek-ai/dsh-tui
 */

import {
  CombinedAutocompleteProvider,
  Container,
  Spacer,
  Text,
  TuiAltScreen,
  ProcessTerminal,
  visibleWidth,
  type Component,
  type SlashCommand,
  type TerminalColorScheme,
} from '@earendil-works/pi-tui'
import type { EditorTheme } from './vendor/editor.ts'
import { Context, Service, type Fiber, type FiberState } from '@deepseek-ai/cordis'
import {
  assembleContextFor,
  installModelSelection,
  type Agent,
  type AssistantStreamFrame,
  type AgentStatus,
} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-loop'
import type {} from '@deepseek-ai/dsh-token-meter'
import type { CommandResult } from '@deepseek-ai/dsh-commands'
import { createUserMessage, errorChain } from '@deepseek-ai/dsh-llm'
import type { ContentBlock, MessageId } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-llm-retry'
import type {} from '@deepseek-ai/dsh-tool-todo'
import { renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import {
  isReplacementSurfaceEvent,
  SessionId,
  type SessionEvent,
  type UserMessage,
} from '@deepseek-ai/dsh-session'
import { foldGoal } from '@deepseek-ai/dsh-goal'
import {
  parseSessionReferenceText,
} from '@deepseek-ai/dsh-session-reference'
import { foldSessionTitle } from '@deepseek-ai/dsh-session-title'
// Type import also declaration-merges the optional `sessionPersistence`
// service onto `Context` so `ctx.get('sessionPersistence')` is typed.
import type {} from '@deepseek-ai/dsh-session-persistence'
import type SkillRegistry from '@deepseek-ai/dsh-skill'
// Type import declaration-merges the `userQuestions` service onto `Context`;
// the ask-user-question queue is registered by ./chat/questions.
import type {} from '@deepseek-ai/dsh-user-questions'
import type {} from '@deepseek-ai/dsh-permission-presets'
import type {} from '@deepseek-ai/dsh-subagent'
import {
  TuiExtensionServiceImpl,
  TuiOverlayManager,
} from './extension/overlay-manager.ts'

import {
  parseTuiPromptTemplate,
  renderTuiPromptTemplate,
  type TuiPromptValueHandle,
} from './prompt.ts'
import type {
  TuiOverlayRequest,
  TuiOverlaySession,
  TuiTheme,
} from './extension/types.ts'
import { displayInlineText, displayText } from './components/text.ts'
import { brandText, createPalette, markdownTheme, renderPalette, selectTheme } from './components/theme.ts'
import { contentText, parseArguments } from './components/content.ts'
import {
  cacheHitRate,
  formatContextLabel,
  formatTokens,
  recordEventUsage,
  sessionTokens,
  tokenThroughput,
} from './chat/tokens.ts'
import {
  fadeGlyph,
  formatQueuedStatus,
  formatStatusDuration,
  latestStep,
  LiveStepPhase,
  openTurn,
  pulseLevel,
  runningPhaseGlyph,
  STATUS_ANIMATION_INTERVAL_MS,
  STATUS_FADE_MS,
  StepTimingTracker,
  TIMING_BUCKET_GLYPHS,
  type StepPosition,
  type TimingTotals,
} from './chat/timing.ts'
import { LiveStreamController } from './chat/stream.ts'
import {
  formatResumeHint,
  resolveTuiConfig,
  type Config,
  type ContextVisibility,
  type ReasoningFold,
} from './config.ts'
import { applyDetailsArguments, createQuietCommand, nextContextVisibility, nextReasoningFold, nextToolCardVisibility, type TranscriptView } from './chat/details.ts'
import { TuiKeymap, cancelRunningTurn, composerAction } from './chat/keymap.ts'
import { createPermissionModeController, type PermissionModeController } from './chat/permission-mode.ts'
import { HistoryStore } from './chat/history-store.ts'
import { createSubagentSwitcher, subagentLabel, type SubagentSwitcher } from './chat/subagents.ts'
import { ChildViewKeys } from './components/child-view-keys.ts'
import { AgentsBrowser } from './chat/agents-browser.ts'
import { ChildViewSlot } from './chat/child-view.ts'
import { CardsOverlay, cardsOverlayWidth } from './components/cards-overlay.ts'
import {
  ContextCardComponent,
  type ToolCardVisibility,
  HeaderComponent,
  StreamingAssistantComponent,
  ToolCardComponent,
  TodoComponent,
  UserMessageComponent,
} from './components/transcript.ts'
import {
  compactTargetLabel,
  DetailsDialog,
  diagnosticMeter,
  formatDiagnosticCount,
  formatDiagnosticNumber,
  formatDiagnosticTime,
  StatusCardComponent,
  PromptContextComponent,
  targetLabel,
  type DetailsSelection,
  type StatusCardRow,
} from './components/dialogs.ts'
import {
  parseSkillCommand,
  renderSkillInvocation,
  SKILL_COMMAND_PREFIX,
} from './chat/skill-invocation.ts'
import { ReferenceAutocompleteProvider } from './chat/autocomplete.ts'
import {
  BANNER_REVEAL_INTERVAL_MS,
  BANNER_REVEAL_STEPS,
  formatCwd,
  gitBranch,
  HintEditor,
  isCompactCheckpoint,
  lastActivityTime,
  sessionReferenceCard,
  transcriptToolCallIds,
} from './chat/helpers.ts'
import { SteeringHistory } from './chat/steering.ts'
import {
  createModelController,
  nextStepRoute,
  NO_MODEL_NOTICE,
  seedHostDefault,
  type ModelController,
} from './chat/model-command.ts'
import { createQuestionQueue } from './chat/questions.ts'
import { createApprovalAnswerer } from './chat/approval.ts'
import { createResumeController } from './chat/resume.ts'
import { buildTuiLayout } from './chat/layout.ts'
import type { TuiRuntime } from './runtime.ts'
import { WorkspaceFileSearch } from './chat/file-autocomplete.ts'
import { TuiDashboardService } from './dashboard.ts'
import { DashboardPane } from './components/dashboard-pane.ts'

export { TuiPromptService } from './prompt.ts'
// The dashboard-pane seam: an out-of-fork producer (the Prong-2 orproxy
// provider/cost bridge) imports these to publish a group into `ctx.dashboard`.
export { TuiDashboardService, type DashboardGroup, type DashboardMetric } from './dashboard.ts'
export { renderSkillInvocation } from './chat/skill-invocation.ts'
export type { TuiResumeHost, TuiRuntime } from './runtime.ts'
export {
  resolveTuiConfig,
  TuiConfigSchema,
  Config,
  type ResolvedTuiConfig,
  type ResolvedTuiThemeConfig,
  type ReasoningFold,
  type TuiConfig,
  type TuiThemeConfig,
} from './config.ts'
export {
  DEFAULT_FILE_SEARCH_EXCLUDED_DIRECTORIES,
  DEFAULT_FILE_SEARCH_MAX_ENTRIES,
  DEFAULT_FILE_SEARCH_MAX_RESULTS,
} from './chat/file-autocomplete.ts'

export type {
  TuiComponent,
  TuiFocusable,
  TuiOverlayAnchor,
  TuiOverlayCloseReason,
  TuiOverlayHost,
  TuiOverlayMargin,
  TuiOverlayOptions,
  TuiOverlayOutcome,
  TuiOverlayRequest,
  TuiOverlaySession,
  TuiOverlayState,
  TuiTheme,
  TuiViewport,
} from './extension/types.ts'

/** First terminal Cordis state: FAILED, DISPOSED, and UNLOADING are unusable. */
const FIBER_FAILED = 3 as FiberState.FAILED

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Terminal-only interaction service, available only while a TUI is mounted. */
    tui: TuiExtensionService
  }
}

export {
  INITIAL_SKILL_KEY,
  MAIN_SESSION_ID_KEY,
  type MainSessionIdentity,
} from './runtime.ts'

/**
 * Optional terminal-local interaction service provided by one mounted TUI.
 *
 * The concrete provider retains pi-tui, focus, and terminal lifecycle state.
 * Plugins receive only effect-owned overlay sessions.
 */
export abstract class TuiExtensionService extends Service {
  /** Exact agent driven by this terminal instance. */
  abstract readonly agent: Agent

  /**
   * Queue an interactive overlay owned by the calling plugin fiber.
   *
   * The TUI displays one overlay at a time in FIFO order. Disposing the caller
   * removes a queued overlay or closes an active one before plugin teardown
   * settles. This live presentation is neither logged nor replayed.
   *
   * @param request - component factory, layout constraints, and cancellation.
   * @returns the effect-owned overlay session.
   * @throws when the TUI has begun shutting down.
   */
  abstract openOverlay(request: TuiOverlayRequest): TuiOverlaySession
}

export const name = 'ui-tui'
export const inject = ['agents', 'sessions', 'commands', 'userQuestions', 'tools', 'llm', 'systemPrompt', 'tokenMeter', 'tuiPrompt', 'permissionPresets', 'subagents', 'sessionProjections']

/** Model guidance for path-only file references selected through the TUI. */
export const FILE_REFERENCE_PROMPT = 'Paths prefixed with @ are files explicitly referenced by the user. Use the read tool when their contents are needed; do not claim to have inspected a file before reading it.'

/**
 * Transcript row standing in for one compacted range. The conversation the
 * compaction replaced stays rendered above it: the marker reports where the
 * model stopped seeing that history, not that the history is gone.
 */
const COMPACTION_MARKER = '… earlier context was compacted …'

interface RunningStatus {
  turn: number | undefined
  timer: ReturnType<typeof setInterval>
  /** Render clock when the turn began; origin of the glyph fade-in. */
  startedAt: number
  /** The most recently rendered phase glyph, handed to the fade-out. */
  lastGlyph: string
}

/** A running glyph fading out after its turn ended, before the caret returns. */
interface FadingStatus {
  glyph: string
  /** Render clock when the turn ended; origin of the glyph fade-out. */
  endedAt: number
  timer: ReturnType<typeof setInterval>
}

/** Width/height adapter for a modal component rendered inside the base TUI flow. */
class InlineModalComponent extends Container {
  constructor(
    component: Component,
    private readonly width: number,
    private readonly maxHeight: number,
  ) {
    super()
    this.addChild(component)
  }

  override render(width: number): string[] {
    const lines = super.render(Math.max(1, Math.min(width, this.width)))
    return lines.slice(0, Math.max(1, this.maxHeight))
  }
}

/** Lifecycle handle for a mounted interactive terminal channel. */
export interface TuiController {
  /** Stop rendering, restore the terminal, and reject pending questions. */
  dispose(): Promise<void>
}

/**
 * Start the interactive pi-tui channel for an already-created target agent.
 * @param ctx - agent, tools, session-event, and user-interaction context.
 * @param config - target agent, banner, and TUI presentation config.
 * @param runtime - terminal and process-exit boundary.
 * @returns lifecycle controller used by the Cordis effect disposer.
 */
export function createTuiChat(
  ctx: Context,
  config: Config,
  runtime: TuiRuntime,
): TuiController {
  const sessionId = SessionId(config.sessionId ?? 'main')
  const agent = ctx.agents.get(sessionId)
  if (agent === undefined) throw new Error(`ui-tui: session "${sessionId}" is not running`)
  const resolved = resolveTuiConfig(config)
  const keymap = new TuiKeymap(resolved.keys)
  const palette = createPalette(resolved.theme.color)
  const mdTheme = markdownTheme(palette)
  // Alternate-screen renderer: the TUI owns a full-screen, self-scrolling,
  // mouse-aware viewport (0.85 capability adoption). Scroll + mouse selection
  // come from the renderer; `setClearOnShrink` is intentionally dropped — it is
  // read only by TuiMainScreen (main-screen scrollback), never by TuiAltScreen.
  const ui = new TuiAltScreen(runtime.terminal, resolved.showHardwareCursor, undefined, {
    mouse: true,
    wheelScrollLines: 3,
    copyOnSelect: true,
    // Clickable jump-to-end affordance, centered on the last row while the
    // transcript is scrolled away from its end — the visible route back to
    // follow-end (a mouse click; PageDown also re-reaches the end).
    scrollToEndIndicator: () => palette.dim('↓ jump to latest'),
  })
  const chat = new Container()
  const viewSlot = new Container()
  viewSlot.addChild(chat)
  const todoContainer = new Container()
  const questionContainer = new Container()
  const inputTemplate = parseTuiPromptTemplate(displayInlineText(resolved.theme.inputPrompt))
  const renderInputPrompt = (): string => renderTuiPromptTemplate(inputTemplate, valueName => ctx.tuiPrompt.get(valueName))
  const initialInputPrompt = renderInputPrompt()
  const editor = new HintEditor(ui, {
    borderColor: palette.dim,
    selectList: selectTheme(palette),
  } satisfies EditorTheme, {
    paddingX: 1,
    frame: 'none',
    prompt: {
      first: initialInputPrompt,
      continuation: ' '.repeat(visibleWidth(initialInputPrompt)),
    },
  })
  editor.hintPrefix = initialInputPrompt
  const historyStore = new HistoryStore()
  let replayHistory: string[] = []
  const unsavedHistory: string[] = []
  let historyWarningShown = false
  const todo = new TodoComponent(palette)
  const compactionStatusLine = new Text('', 0, 0)
  let reasoningFold: ReasoningFold = resolved.reasoningFold
  // Alt+T cycles collapsed -> expanded -> hidden from the configured startup
  // state. Hidden drops cards; collapsed previews; expanded shows full bodies.
  let toolsVisibility: ToolCardVisibility = resolved.toolCardVisibility
  let contextVisibility: ContextVisibility = resolved.contextVisibility
  let streaming: StreamingAssistantComponent | undefined
  let completedStreaming: StreamingAssistantComponent | undefined
  // Live per-step phase for the status glyph, fed by `agent/assistant-stream`
  // frames: the open step's chunks are no longer in the durable log (V3 embeds
  // the whole stream in the settled event), so the log cannot derive the phase.
  const livePhase = new LiveStepPhase()
  // Classifies live assistant-stream frames and rejects a stale/superseded one
  // (delayed, or from a replaced attempt) so it cannot corrupt the live render.
  const liveStream = new LiveStreamController()
  // One shared accumulator serves every step's timing footer; per-footer
  // replay of the whole log is quadratic on a long resumed session.
  const stepTimingTracker = new StepTimingTracker()
  // Structured metric registry for the runtime dashboard pane (viability spike).
  // In-fork groups are folded in by `updateDashboard` on the status cadence; the
  // orproxy provider/cost bridge (Prong 2) publishes into the same service.
  const dashboardService = new TuiDashboardService(ctx)
  // The Provider group is intentionally NOT seeded here: it has no in-fork source, so a stock TUI shows only
  // the in-fork Timing/Tokens/Context columns (no empty placeholder). An out-of-fork producer — the Olympus
  // orproxy provider/cost bridge — owns it entirely, publishing through this same public service; because it
  // sets the group only after the in-fork groups exist, its Provider column renders last (rightmost).
  // Assistant step components in model order per turn, for hidden-mode folding:
  // with tool cards hidden, a turn keeps one Assistant header and later steps
  // render as headerless continuations (see applyTurnFolding).
  const assistantSteps = new Map<number, StreamingAssistantComponent[]>()
  let runningStatus: RunningStatus | undefined
  let fadingStatus: FadingStatus | undefined
  /**
   * Live standalone compaction observed by this process. Never derive this
   * state from history: a resumed log may contain a stale orphaned start.
   */
  let compacting: {
    startedAt: number
    timer: ReturnType<typeof setInterval>
  } | undefined
  // TUI steering submissions that the inbox has not yet claimed or discarded.
  // Correlation ids avoid guessing whether a running-state submission actually
  // joined steering or fell back to the queued-turn FIFO during turn close.
  const pendingSteering = new Set<MessageId>()
  let disposed = false
  let shuttingDown: Promise<void> | undefined
  // Optional: skills mount conditionally, so read the global service store
  // rather than declaring an injection that would make the TUI require them.
  const skills = ctx.get('skills')
  const cwd = agent.session.header.cwd ?? process.cwd()
  const fileSearch = new WorkspaceFileSearch(cwd, {
    maxResults: resolved.fileSearchMaxResults,
    maxEntries: resolved.fileSearchMaxEntries,
    excludedDirectories: resolved.fileSearchExcludedDirectories,
  })
  const skillAbort = new AbortController()
  const tokens = sessionTokens(agent.session)
  const toolCards = new Map<string, ToolCardComponent>()
  const allToolCards = new Set<ToolCardComponent>()
  const contextCards = new Set<ContextCardComponent>()
  const liveErrors = new Set<string>()
  const commandControllers = new Set<AbortController>()
  const referenceControllers = new Set<AbortController>()
  let tuiServiceFiber: Fiber | undefined
  /** The model line's label: the next step's route, or "model unset". */
  const modelLabel = (): string => {
    const selected = agent.model.current()
    return selected === undefined ? 'model unset' : compactTargetLabel(selected)
  }
  // `updatePromptValues` (defined below) closes over the model controller, but
  // the controller needs `appendNotice`/`overlayManager`, defined after that
  // closure. Declare here, assign once after those exist, and defer the first
  // `updatePromptValues()` call until after the assignment so no read precedes it.
  // oxlint-disable-next-line prefer-const -- single assignment is a forward-reference, not a const.
  let modelController!: ModelController
  let permissionController!: PermissionModeController
  let subagentSwitcher!: SubagentSwitcher
  let agentsBrowser!: AgentsBrowser
  const now = (): number => runtime.now?.() ?? Date.now()
  const agentStatus = (): AgentStatus => agent.status
  const isDisposed = (): boolean => disposed

  // A configured subtitle renders as a banner line; when absent, the banner has
  // no subtitle. The banner itself sweeps in on start (see startBannerReveal).
  let sessionTitle = foldSessionTitle(agent.session.snapshotEvents())?.title
  const header = new HeaderComponent(
    agent,
    () => sessionTitle ?? config.welcome,
    palette,
    resolved.theme.color && resolved.theme.truecolor,
  )
  const formattedCwd = displayText(runtime.formatCwd?.(agent.session.header.cwd) ?? formatCwd(agent.session.header.cwd))
  const branch = runtime.gitBranch?.(cwd) ?? gitBranch(cwd)
  const promptValues: TuiPromptValueHandle[] = [
    ctx.tuiPrompt.register('cwd', palette.bold(palette.accent(formattedCwd))),
    ctx.tuiPrompt.register('git/worktree', branch === undefined ? undefined : palette.dim(` (${displayText(branch)})`)),
    ctx.tuiPrompt.register('token_meter/cache_hit_rate'),
    ctx.tuiPrompt.register('model'),
    ctx.tuiPrompt.register('permission'),
    ctx.tuiPrompt.register('context'),
    ctx.tuiPrompt.register('session'),
    ctx.tuiPrompt.register('queued'),
    ctx.tuiPrompt.register('symbol', palette.bold(palette.accent('dsh'))),
    ctx.tuiPrompt.register('indicator', palette.dim('> ')),
  ]
  const [cwdValue, gitValue, tokenValue, modelValue, permissionValue, contextValue, sessionValue, queuedValue, symbolValue, indicatorValue] = promptValues
  /* v8 ignore next -- the fixed built-in registration list always supplies each handle. */
  if (cwdValue === undefined || gitValue === undefined || tokenValue === undefined || modelValue === undefined || permissionValue === undefined
    || contextValue === undefined || sessionValue === undefined || queuedValue === undefined || symbolValue === undefined || indicatorValue === undefined) {
    throw new Error('TUI prompt built-ins failed to initialize')
  }
  // Fold the in-fork session metrics into the dashboard service. Everything here is
  // already in-process from the session event stream — no middleware plugin. This
  // never sets the Provider/Cost metrics: those have no in-fork source and are owned
  // entirely by the out-of-fork orproxy bridge — it stacks Provider into the `meta`
  // column (below Model) and Cost into the `ctx` column (below fill/used).
  // SYNC-BEFORE-ASYNC ORDERING: the fork sets the `context` (column `ctx`) and
  // `session` (column `meta`) groups synchronously during boot; the out-of-fork
  // bridge only mutates the store on an async setInterval poll tick (its first tick
  // fires after boot yields to the event loop), so the fork's groups are always in
  // their columns before the bridge's provider/cost groups are first published —
  // Provider renders below Model and Cost below fill/used, with no cross-producer
  // ordering API. `meta` renders rightmost.
  const updateDashboard = (): void => {
    const events = agent.session.snapshotEvents()
    const at = now()
    // The latest step — live while running, the just-finished one once it closes
    // — so the timing group holds final durations between steps instead of
    // blanking. Read from the log, so a resumed all-complete log still shows it.
    const position = latestStep(events)
    const totals: TimingTotals | undefined = position === undefined
      ? undefined
      : stepTimingTracker.totalsAt(events, position, at)
    // Values are PLAIN strings — the dashboard pane applies the recessed (dim) tone uniformly, so an
    // out-of-fork producer (the orproxy bridge, which has no palette) renders identically. Labels/titles are
    // colored by the pane too.
    const duration = (value: number | undefined): string | undefined =>
      value === undefined ? undefined : formatStatusDuration(value)
    dashboardService.setGroup('timing', {
      title: 'Timing',
      metrics: [
        { label: 'Wait', value: duration(totals?.ttft) },
        { label: 'Think', value: duration(totals?.thinking) },
        { label: 'Resp', value: duration(totals?.responding) },
        { label: 'Tools', value: duration(totals?.tools) },
      ],
    })
    const rate = cacheHitRate(tokens)
    // Token throughput (TP): the LATEST step's output tokens over its response wall-time
    // (both from the llm stream's per-step usage chunk + timing buckets). Settles at step
    // end like the Timing durations; undefined ('—') until a step reports both.
    const stepUsageKey = position === undefined ? undefined : `${position.turn}:${position.step}`
    const stepOutput = stepUsageKey === undefined ? undefined : tokens.byStep.get(stepUsageKey)?.outputTokens
    const tps = tokenThroughput(stepOutput, totals?.responding ?? 0)
    dashboardService.setGroup('tokens', {
      title: 'Tokens',
      metrics: [
        { label: '↑In', value: formatTokens(tokens.input) },
        { label: '↓Out', value: formatTokens(tokens.output) },
        { label: 'Cache', value: rate === undefined ? undefined : `${rate}%` },
        { label: 'TP', value: tps === undefined ? undefined : `${Math.round(tps)} tok/s` },
      ],
    })
    const contextWindow = modelController.contextWindow()
    const used = Math.max(0, Math.round(ctx.tokenMeter.measure(agent.session).totalTokens))
    // One value-only row: `N% (used/total)`. The orproxy bridge stacks the Cost group below it.
    const contextValue = contextWindow === undefined
      ? undefined
      : `${Math.min(100, Math.round((used / contextWindow) * 100))}% (${formatTokens(used)}/${formatTokens(contextWindow)})`
    dashboardService.setGroup('context', {
      column: 'ctx',
      title: 'Context',
      metrics: [{ label: '', value: contextValue }],
    })
    // The `meta` column: CWD, Branch, Session ID, Model (Model + Branch moved off
    // the status line). The out-of-fork bridge stacks Provider below these rows in
    // the same column. Set every tick — fork-owned, so re-stamping is safe (the
    // no-restamp lesson only forbids the tick overwriting the BRIDGE's group) —
    // so Model reflects a mid-session /model swap. The setGroup key is stable, so
    // the column keeps its first-set (rightmost) position across ticks.
    dashboardService.setGroup('session', {
      column: 'meta',
      title: '',
      metrics: [
        { label: 'CWD', value: formattedCwd },
        { label: 'Branch', value: branch === undefined ? undefined : displayText(branch) },
        { label: 'Session ID', value: displayText(agent.session.id) },
        { label: 'Model', value: displayText(modelLabel()) },
      ],
    })
  }
  const updatePromptValues = (): void => {
    const renderTime = now()
    cwdValue.set(palette.bold(palette.accent(formattedCwd)))
    gitValue.set(branch === undefined ? undefined : palette.dim(` (${displayText(branch)})`))
    const rate = cacheHitRate(tokens)
    const usage = `↑${formatTokens(tokens.input)} ↓${formatTokens(tokens.output)}`
    modelValue.set(`  ${palette.dim(displayText(modelLabel()))}`)
    permissionValue.set(permissionController.label())
    tokenValue.set(`  ${palette.dim(rate === undefined ? usage : `${usage}  cache ${rate}%`)}`)
    const contextWindow = modelController.contextWindow()
    const usedContext = Math.max(0, Math.round(ctx.tokenMeter.measure(agent.session).totalTokens))
    contextValue.set(contextWindow === undefined
      ? undefined
      : `  ${palette.dim(formatContextLabel(usedContext, contextWindow))}`)
    sessionValue.set(`  ${palette.dim(displayText(agent.session.id))}`)
    const queued = runningStatus === undefined ? undefined : formatQueuedStatus(pendingSteering.size)
    queuedValue.set(queued === undefined ? undefined : palette.dim(queued))
    symbolValue.set(palette.bold(palette.accent('dsh')))
    compactionStatusLine.setText(compacting === undefined
      ? ''
      : palette.dim(`Context being compacted ${formatStatusDuration(renderTime - compacting.startedAt)}`))
    // `${indicator}` owns the caret column and its trailing gap before the
    // cursor. The active status glyph replaces the `>` caret in place — same
    // width every frame — fading in when work starts, throbbing while it runs,
    // and fading out after it ends before the plain `>` returns. Only the gray
    // brightness changes, so the cursor never shifts.
    const statusGlyph = runningPhaseGlyph(
      livePhase,
      runningStatus !== undefined,
      compacting !== undefined,
    )
    // Remember the live phase glyph so the fade-out shows it, not the ttft
    // fallback the derivation returns once the closing turn's step has ended.
    if (runningStatus !== undefined && statusGlyph !== undefined) runningStatus.lastGlyph = statusGlyph
    // The fade envelope gates appear/disappear; the active throb breathes the
    // glyph throughout the operation. Truecolor opacity is envelope × throb; the
    // non-truecolor fallback keys visibility off the envelope alone, so the
    // throb never blinks it. `envelope` clamps to [0, 1].
    const activeSince = runningStatus?.startedAt ?? compacting?.startedAt
    const envelope = activeSince !== undefined && statusGlyph !== undefined
      ? { glyph: statusGlyph, level: Math.min(1, (renderTime - activeSince) / STATUS_FADE_MS) }
      : fadingStatus !== undefined
        ? { glyph: fadingStatus.glyph, level: Math.max(0, 1 - (renderTime - fadingStatus.endedAt) / STATUS_FADE_MS) }
        : undefined
    const caret = envelope === undefined
      ? palette.dim('>')
      : fadeGlyph(
        envelope.glyph,
        palette,
        resolved.theme.color,
        resolved.theme.color && resolved.theme.truecolor,
        envelope.level * pulseLevel(renderTime),
        envelope.level >= 0.5,
      )
    indicatorValue.set(`${caret}${palette.dim(' ')}`)
    updateDashboard()
  }
  const dashboardPane = new DashboardPane(() => dashboardService.groups(), palette)
  const promptContext = new PromptContextComponent(
    parseTuiPromptTemplate(displayInlineText(resolved.theme.leftPrompt)),
    parseTuiPromptTemplate(displayInlineText(resolved.theme.rightPrompt)),
    valueName => ctx.tuiPrompt.get(valueName),
  )
  todoContainer.addChild(todo)
  // Alt-screen layout tree (see ./chat/layout.ts): flow content (header,
  // transcript, todo, compaction) inside the SOLE primary ScrollView; prompt /
  // inline-modal mount / editor pinned below. chat stays transcript-only, so its
  // in-place children mutations keep their index meaning.
  const childViewKeys = new ChildViewKeys(keymap, () => {
    agentsBrowser.backFromChild()
  }, action => {
    const current = subagentSwitcher.details
    const next: TranscriptView = action === 'tools'
      ? { ...current, tools: nextToolCardVisibility(current.tools) }
      : action === 'reasoning'
        ? { ...current, reasoning: nextReasoningFold(current.reasoning) }
        : { ...current, context: nextContextVisibility(current.context) }
    subagentSwitcher.setDetails(next)
  })
  const { root: layoutRoot, transcriptScroll } = buildTuiLayout({
    header, chat: viewSlot, todoContainer, compactionStatusLine, childViewKeys,
    dashboard: dashboardPane, promptContext, questionContainer, editor,
  })
  ui.setLayoutRoot(layoutRoot)
  ui.setFocus(editor)
  const updateTerminalTitle = (): void => {
    runtime.terminal.setTitle(displayText(
      sessionTitle === undefined ? resolved.title : `${sessionTitle} — ${resolved.title}`,
    ))
  }
  updateTerminalTitle()

  // Children built before the controllers exist (the subagent switcher refreshes in its constructor) may ask for a
  // render; it waits for construction to end, when one render runs, so no render reads an unassigned controller.
  let constructed = false
  let renderDeferred = false
  const requestRender = (): void => {
    if (disposed) return
    if (!constructed) { renderDeferred = true; return }
    updatePromptValues()
    const inputPrompt = renderInputPrompt()
    editor.setPrompt({ first: inputPrompt, continuation: ' '.repeat(visibleWidth(inputPrompt)) })
    editor.hintPrefix = inputPrompt
    promptContext.invalidate()
    ui.requestRender()
  }
  // A prompt value that changes on its own schedule (e.g. a plugin-owned
  // `${custom}` fragment) redraws through the registry's coalesced notification;
  // built-ins are already covered by the state-change callers of requestRender.
  const disposePromptChanges = ctx.tuiPrompt.subscribe(requestRender)
  // An EXTERNAL producer (the orproxy provider/cost bridge, Prong 2) updates a
  // dashboard group out of band; repaint only — never re-run the in-fork producer
  // (`updateDashboard`), which would feed back into its own notification.
  const disposeDashboardChanges = ctx.dashboard.subscribe(() => {
    if (!disposed) ui.requestRender()
  })

  const appendNotice = (message: string, kind: 'info' | 'warning' | 'error' = 'info'): void => {
    const color = kind === 'error' ? palette.error : kind === 'warning' ? palette.warning : palette.dim
    chat.addChild(new Spacer(1))
    chat.addChild(new Text(color(displayText(message)), 0, 0))
    requestRender()
  }

  const childViewSlot = new ChildViewSlot(
    viewSlot, chat, transcriptScroll, () => ui.setFocus(editor),
    full => { if (full) ui.requestRender(true); else requestRender() },
  )
  subagentSwitcher = createSubagentSwitcher({
    ctx, main: agent, palette, resolved,
    onRows: (rows) => {
      agentsBrowser?.setRows(rows)
      requestRender()
    },
    onView: view => childViewSlot.set(view),
    onRender: requestRender,
    onError: message => appendNotice(message, 'warning'),
  })
  const focusAgents = (): Promise<void> => agentsBrowser.open()

  const historyWarning = (): void => {
    if (historyWarningShown) return
    historyWarningShown = true
    appendNotice('Prompt history storage unavailable; in-memory recall still works.', 'warning')
  }
  const refreshHistory = (): readonly string[] | undefined => {
    try {
      const persisted = historyStore.load()
      const persistedTexts = new Set(persisted)
      return [
        ...unsavedHistory.filter(text => !persistedTexts.has(text)),
        ...persisted,
        ...replayHistory.filter(text => !persistedTexts.has(text)),
      ].slice(0, 500)
    } catch {
      historyWarning()
      return undefined // keep the editor's current in-memory snapshot
    }
  }
  editor.onHistoryNavigationStart = refreshHistory
  const recordHistory = (text: string): void => {
    editor.addToHistory(text)
    try {
      if (!historyStore.append(text)) unsavedHistory.unshift(text)
    } catch {
      unsavedHistory.unshift(text)
      historyWarning()
    }
  }

  const extensionTheme: TuiTheme = Object.freeze({
    text: (value: string) => palette.text(value),
    brand: (value: string) => resolved.theme.color
      ? resolved.theme.truecolor ? brandText(value) : palette.brand(value)
      : value,
    dim: (value: string) => palette.dim(value),
    accent: (value: string) => palette.accent(value),
    success: (value: string) => palette.success(value),
    warning: (value: string) => palette.warning(value),
    error: (value: string) => palette.error(value),
    bold: (value: string) => palette.bold(value),
  })
  const overlayManager = new TuiOverlayManager({
    viewport: () => Object.freeze({
      columns: runtime.terminal.columns,
      rows: runtime.terminal.rows,
    }),
    theme: () => extensionTheme,
    display: displayText,
    show: (component, options, placement) => {
      if (placement === 'overlay') {
        return ui.showOverlay(component, options === undefined
          ? undefined
          : {
            ...options,
            ...typeof options.margin === 'object'
              ? { margin: { ...options.margin } }
              : {},
          })
      }
      const modal = new InlineModalComponent(
        component,
        resolved.questionDialogWidth,
        resolved.questionDialogMaxHeight,
      )
      questionContainer.clear()
      questionContainer.addChild(modal)
      ui.setFocus(component)
      return {
        hide(): void {
          questionContainer.clear()
          ui.setFocus(editor)
        },
      }
    },
    invalidate: requestRender,
    reportError: (error) => {
      const message = errorChain(error)
      ctx.logger.warn(`ui-tui: overlay failed: ${message}`)
      /* v8 ignore next -- shutdown removes overlays before the terminal stops */
      if (disposed) return
      appendNotice(`TUI overlay failed: ${message}`, 'error')
    },
  })

  agentsBrowser = new AgentsBrowser({
    switcher: subagentSwitcher, overlays: overlayManager, keymap, palette,
    mainDetails: () => ({ tools: toolsVisibility, reasoning: reasoningFold, context: contextVisibility }),
    viewport: () => ({ columns: runtime.terminal.columns, rows: runtime.terminal.rows }),
    focusChild: () => { ui.setFocus(childViewKeys) },
    isDisposed: () => disposed,
  })

  permissionController = createPermissionModeController(
    ctx.permissionPresets,
    agent.session,
    palette,
    async text => { await runCommand(text) },
    text => appendNotice(text, 'warning'),
  )

  modelController = createModelController({
    ctx,
    resolved,
    palette,
    overlayManager,
    model: agent.model,
    appendNotice,
    requestRender,
    isDisposed,
  })
  constructed = true
  if (renderDeferred) requestRender()
  else updatePromptValues()

  // Seed the initial model from the host's model-provider plugin when nothing else bound it (no recorded
  // selection, no logged header, empty agent options ⇒ `agent.model.current()` is undefined). A TUI shell composes
  // with the host's default rather than hardcoding one: the host publishes `{provider, model}` under the
  // `modelProviderDefault` context value (`ctx.provide`), which we read here. The publisher is a `--patch` plugin
  // that may activate BEFORE this synchronous mount (seed now) OR AFTER it (re-seed on `llm/adapters-updated`,
  // which its `registerAdapter` emits right after it provides the value). A later `/model` pick still wins — this
  // only ever fills an unset selection, and records nothing (`seedHostDefault`).
  const applyHostDefault = (): void => {
    if (!seedHostDefault(agent, ctx.get('modelProviderDefault', false))) return
    modelController.resetContextResolution()
    updatePromptValues()
    requestRender()
  }
  applyHostDefault()
  const disposeHostDefault = ctx.on('llm/adapters-updated', () => applyHostDefault())

  const renderStatus = (): void => {
    streaming?.invalidate()
    requestRender()
  }

  /** Stop the turn-phase running and fade-out timers and drop both states. */
  const clearTurnStatus = (): void => {
    if (runningStatus !== undefined) {
      clearInterval(runningStatus.timer)
      runningStatus = undefined
    }
    if (fadingStatus !== undefined) {
      clearInterval(fadingStatus.timer)
      fadingStatus = undefined
    }
    runtime.terminal.setProgress(compacting !== undefined)
  }

  /** Hard clear: drop every indicator, including a live compaction bracket. */
  const clearStatus = (): void => {
    if (compacting !== undefined) {
      clearInterval(compacting.timer)
      compacting = undefined
    }
    clearTurnStatus()
  }

  /**
   * Hand the last active glyph to a fade-out that re-renders until it settles
   * on the `>` caret, then stops its own timer. A hard clear (teardown) skips
   * this via {@link clearStatus}.
   */
  const beginFadeOut = (glyph: string): void => {
    clearTurnStatus()
    const fading: FadingStatus = {
      glyph,
      endedAt: now(),
      timer: setInterval(() => {
        if (now() - fading.endedAt >= STATUS_FADE_MS) clearTurnStatus()
        renderStatus()
      }, STATUS_ANIMATION_INTERVAL_MS),
    }
    fadingStatus = fading
  }

  const setStatus = (status: AgentStatus): void => {
    const priorTurn = runningStatus?.turn
    const fadeOutGlyph = status !== 'running' ? runningStatus?.lastGlyph : undefined
    if (status === 'running') clearTurnStatus()
    else if (fadeOutGlyph !== undefined) beginFadeOut(fadeOutGlyph)
    else clearTurnStatus()
    editor.borderColor = status === 'running' ? text => palette.accent(text) : text => palette.dim(text)
    editor.hint = status === 'running' ? palette.dim(displayInlineText(resolved.theme.inputPlaceholder)) : undefined
    if (status === 'running') {
      const turn = priorTurn ?? openTurn(agent.session.snapshotEvents())
      const running: RunningStatus = {
        turn,
        startedAt: now(),
        // Seed with the current phase (ttft before the first step opens) so the
        // fade-out always has a glyph, even for a turn that ends before a render.
        lastGlyph: TIMING_BUCKET_GLYPHS[livePhase.phase() ?? 'ttft'],
        // Refresh every tick so the fading prompt phase glyph animates even
        // before the first token, when no streaming component exists yet.
        timer: setInterval(renderStatus, STATUS_ANIMATION_INTERVAL_MS),
      }
      runningStatus = running
      runtime.terminal.setProgress(true)
    }
    requestRender()
  }

  const refreshStatus = (): void => {
    renderStatus()
  }

  const parsedTool = (event: Extract<SessionEvent, { type: 'tool/call' }>): ToolCardComponent => {
    const parsed = parseArguments(event.data.arguments)
    const card = new ToolCardComponent(
      event.data.name,
      parsed,
      ctx.tools.get(event.data.name, agent),
      resolved.maxToolOutputLines,
      resolved.maxDiffEditLength,
      palette,
      mdTheme,
    )
    card.setVisibility(toolsVisibility)
    toolCards.set(event.data.callId, card)
    allToolCards.add(card)
    return card
  }

  /**
   * Re-derive hidden-mode folding for one turn: the first step with a visible
   * body owns the turn's single Assistant header, every other step renders as a
   * headerless continuation (empty ones render nothing). Any other visibility
   * restores the per-step headers.
   */
  const applyTurnFolding = (turn: number): void => {
    const steps = assistantSteps.get(turn)
    if (steps === undefined) return
    let headerSeen = false
    for (const step of steps) {
      if (toolsVisibility !== 'hidden') {
        step.setFoldedContinuation(false)
      } else if (!headerSeen && step.hasVisibleBody()) {
        headerSeen = true
        step.setFoldedContinuation(false)
      } else {
        step.setFoldedContinuation(true)
      }
    }
  }

  const registerAssistantStep = (component: StreamingAssistantComponent): void => {
    const steps = assistantSteps.get(component.position.turn) ?? []
    steps.push(component)
    assistantSteps.set(component.position.turn, steps)
    applyTurnFolding(component.position.turn)
  }

  const removeStreaming = (current: StreamingAssistantComponent | undefined): void => {
    if (current === undefined) return
    for (const child of [current, current.timing]) {
      const index = chat.children.indexOf(child)
      /* v8 ignore next -- streaming components and their timing footers are retained only while attached to the chat. */
      if (index >= 0) chat.children.splice(index, 1)
    }
    const steps = assistantSteps.get(current.position.turn)
    /* v8 ignore next -- every attached streaming component is registered in the fold map. */
    if (steps === undefined) return
    const index = steps.indexOf(current)
    /* v8 ignore next -- registration precedes attachment, so the component is present until this removal. */
    if (index < 0) return
    steps.splice(index, 1)
    // A retracted step may have owned the turn's hidden-mode header.
    applyTurnFolding(current.position.turn)
  }

  /**
   * Move the running step's timing footer to the tail of the chat so it trails
   * the tool cards the step just appended. A completed footer (its step ended,
   * so `streaming` is cleared) stays pinned where it is.
   */
  const trailStreamingTiming = (): void => {
    /* v8 ignore next -- every replayed tool event follows its step/start, so an open step always owns an attached footer here. */
    if (streaming === undefined) return
    const footer = streaming.timing
    const index = chat.children.indexOf(footer)
    /* v8 ignore next -- the open step's footer is attached to the chat whenever a tool event of that step renders. */
    if (index < 0) return
    chat.children.splice(index, 1)
    chat.addChild(footer)
  }

  const clearStreaming = (): void => {
    removeStreaming(streaming)
    streaming = undefined
    liveStream.reset()
    livePhase.reset()
  }

  // Drop a partial live render (a superseded, retried, or abandoned attempt).
  // Does NOT reset `liveStream`: the superseding `begin` has already set the new
  // live attempt, and an `end`/`step/end` clears tracking on the normal path.
  const retractFailedStreaming = (): void => {
    removeStreaming(streaming ?? completedStreaming)
    streaming = undefined
    completedStreaming = undefined
    livePhase.reset()
  }

  const startAssistantStep = (position: StepPosition): void => {
    streaming = new StreamingAssistantComponent(
      position,
      () => agent.session.snapshotEvents(),
      stepTimingTracker,
      now,
      reasoningFold,
      palette,
      mdTheme,
    )
    registerAssistantStep(streaming)
    chat.addChild(streaming)
    chat.addChild(streaming.timing)
  }

  // Create the step's component only if one is not already open for it.
  // Idempotent across the two channels that can open it: the durable `step/start`
  // event and a `begin` stream frame can arrive in either order, so neither must
  // orphan a component the other already created.
  const ensureAssistantStep = (position: StepPosition): void => {
    if (streaming === undefined || streaming.isSettled() || !chat.children.includes(streaming)
      || streaming.position.turn !== position.turn || streaming.position.step !== position.step) {
      startAssistantStep(position)
    }
  }

  // Live incremental rendering. V3 no longer logs per-chunk `assistant/chunk`
  // events (the stream is embedded in the settled assistant/message|attempt), so
  // token-by-token deltas arrive on the ephemeral, agent-scoped
  // `agent/assistant-stream` channel. `session/event` still delivers the durable
  // events that settle (assistant/message) or drop (assistant/attempt) the step.
  // `liveStream` guards frame identity; this glue applies its decision.
  const onStreamFrame = (frame: AssistantStreamFrame): void => {
    const action = liveStream.frame(frame)
    switch (action.kind) {
      case 'begin':
        // Drop a superseded attempt's partial render before the new one starts.
        if (action.superseded) retractFailedStreaming()
        // step/start (durable) normally created the component; ensure one exists
        // if this frame outran its step/start or follows a retract.
        ensureAssistantStep(action.position)
        livePhase.begin()
        requestRender()
        break
      case 'chunk':
        /* v8 ignore next -- a begin always precedes a live chunk, so the component exists. */
        if (streaming === undefined) break
        streaming.update(action.chunk)
        applyTurnFolding(action.position.turn)
        livePhase.observe(action.time, action.chunk)
        requestRender()
        break
      case 'end':
        // A committed assistant/message settles via its durable event; only an
        // abandoned attempt or a messageless commit drops the partial render.
        if (action.retract) retractFailedStreaming()
        livePhase.reset()
        requestRender()
        break
      case 'ignore':
        break
    }
  }

  // Steering is no longer a dedicated event type: `agent/inbox/spliced`
  // events identify which `user/message` was claimed from the next-step
  // inbox, so the fold must see every event in order.
  const steeringHistory = new SteeringHistory()
  const renderEvent = (
    event: SessionEvent,
    options: {
      addHistory: boolean
    },
  ): void => {
    const isSteering = steeringHistory.apply(event)
    // The react loop admits prompt-boundary messages at the step boundary, so
    // their user/message events land after step/start created this step's
    // assistant component; keep admission-time rows above the reply they
    // produce. Steering keeps plain append order: it arrives mid-turn, after
    // the in-flight output it steers.
    const insertAboveCurrentStep = (...components: Component[]): void => {
      const anchor = streaming === undefined ? -1 : chat.children.indexOf(streaming)
      if (anchor >= 0) chat.children.splice(anchor, 0, ...components)
      else for (const component of components) chat.addChild(component)
    }
    switch (event.type) {
      case 'user/message': {
        if (isSteering) {
          const steeringText = displayText(contentText(event.data.content).trim())
          if (steeringText) {
            chat.addChild(new Spacer(1))
            chat.addChild(new UserMessageComponent(steeringText, palette, mdTheme, 'Steering'))
          }
          break
        }
        // Injected context (plugin/goal source) renders as a dim context card,
        // not a human bubble; only a direct human prompt is a user message. The
        // boolean avoids narrowing `source`, so the label keeps its full union.
        const source = event.data.source
        if (source.kind !== 'user') {
          const references = sessionReferenceCard(event.data.source)
          if (references !== undefined) {
            const card = new ContextCardComponent('Referenced sessions', references.join(', '), resolved.maxToolOutputLines, palette)
            card.setVisibility(contextVisibility)
            contextCards.add(card)
            insertAboveCurrentStep(card)
            break
          }
          const text = contentText(event.data.content).trim()
          /* v8 ignore next -- context events with empty content are rejected by their owning producers. */
          if (text) {
            // The tui type view lacks plugin-augmented source kinds (e.g. goal),
            // so read the display label without narrowing on `kind`. The session
            // log is a durable/replay boundary: a corrupt or foreign injected
            // source may not match the typed shape, so fall back to `context`.
            const labelled = source as { kind?: unknown; plugin?: unknown }
            const label = typeof labelled.plugin === 'string' ? labelled.plugin
              : typeof labelled.kind === 'string' ? labelled.kind
                : 'context'
            const card = new ContextCardComponent(label, text, resolved.maxToolOutputLines, palette)
            card.setVisibility(contextVisibility)
            contextCards.add(card)
            insertAboveCurrentStep(card)
          }
          break
        }
        const text = displayText(contentText(event.data.content).trim())
        if (text) {
          insertAboveCurrentStep(new Spacer(1), new UserMessageComponent(text, palette, mdTheme))
          if (options.addHistory) editor.addToHistory(text)
        }
        break
      }
      case 'developer/message': {
        // Harness notices (e.g. tool-registry additions/removals) render as context, as upstream's chat UI does.
        const text = contentText(event.data.message.content).trim()
        if (text) {
          const card = new ContextCardComponent(event.data.message.source.kind, text, resolved.maxToolOutputLines, palette)
          card.setVisibility(contextVisibility)
          contextCards.add(card)
          insertAboveCurrentStep(card)
        }
        break
      }
      case 'step/start':
        ensureAssistantStep(event.data)
        break
      case 'assistant/attempt':
        // A committed-but-messageless attempt (failed / retried / cancelled /
        // stream-error). Its timing and usage are folded by the tracker and the
        // token accounting; here, drop any partial live render still open for
        // this step so the retry (or final message) starts clean. Replay hits
        // this too: the following assistant/message re-creates the component.
        if (streaming !== undefined && !streaming.isSettled()
          && streaming.position.turn === event.data.turn && streaming.position.step === event.data.step) {
          retractFailedStreaming()
        }
        break
      case 'assistant/message':
        completedStreaming = undefined
        // A settled component stays attached but never absorbs a later message
        // of the same step; both the live and replay paths start a new one.
        if (streaming === undefined || streaming.isSettled() || !chat.children.includes(streaming)) startAssistantStep(event.data)
        if (streaming !== undefined) {
          streaming.settle(event.data.message.content)
          applyTurnFolding(streaming.position.turn)
        }
        break
      case 'llm/retry': {
        retractFailedStreaming()
        const retryLimit = event.data.mode === 'always' ? '∞' : String(event.data.maxRetries)
        appendNotice(
          `Retrying model request (${event.data.retry}/${retryLimit}) in ${event.data.delayMs}ms: ${event.data.failure.message}`,
          'warning',
        )
        break
      }
      // No external Spacer for tool cards: the card renders its own leading
      // gap, so the hidden state removes the row and the gap together.
      case 'tool/call':
        chat.addChild(parsedTool(event))
        trailStreamingTiming()
        // A live tool/call has no stream chunk; move the glyph to the tools phase.
        livePhase.tools()
        break
      case 'tool/result': {
        const callId = event.data.message.source.callId
        let card = toolCards.get(callId)
        if (card === undefined) {
          card = new ToolCardComponent(
            'tool',
            { value: {}, valid: true },
            undefined,
            resolved.maxToolOutputLines,
            resolved.maxDiffEditLength,
            palette,
            mdTheme,
          )
          card.setVisibility(toolsVisibility)
          chat.addChild(card)
          allToolCards.add(card)
        }
        card.updateResult(event.data)
        toolCards.delete(callId)
        trailStreamingTiming()
        break
      }
      case 'todo/write':
        todo.update(event.data.todos)
        break
      case 'turn/start':
        // Plan strip is turn-scoped: keep it after turn/end for reading, clear on the next turn.
        todo.update([])
        break
      case 'session/title':
        sessionTitle = event.data.title
        header.invalidate()
        updateTerminalTitle()
        break
      case 'step/end':
        if (streaming === undefined) startAssistantStep(event.data)
        streaming?.complete(event.time)
        completedStreaming = streaming
        streaming = undefined
        // The step's live attempt is over; the glyph falls back to model-wait
        // until the next step's frames arrive.
        liveStream.reset()
        livePhase.reset()
        break
      // Every turn/end kind presents why the agent stopped: `completed` is
      // presented by the settled assistant message and its Completed timing
      // header; every other kind appends an explicit notice.
      case 'turn/end': {
        clearStreaming()
        const reason = event.data.reason
        switch (reason.kind) {
          case 'completed':
            break
          case 'error': {
            // agent/error reports failures live per step; the durable reason
            // carries only the flattened failure, so dedupe per turn.
            const key = String(event.data.turn)
            if (!liveErrors.delete(key)) appendNotice(reason.error.message, 'error')
            break
          }
          case 'aborted':
            appendNotice(
              reason.reason.kind === 'disposed'
                ? 'Turn stopped: the agent was disposed.'
                : 'Turn cancelled.',
              'warning',
            )
            break
          case 'max-tokens':
            appendNotice('The model reached its output-token limit.', 'warning')
            break
          case 'interrupted':
            appendNotice('The previous process ended during this turn.', 'warning')
            break
          default:
            // TurnEndReasonMap is merge-extensible: a plugin-added outcome
            // still names why the agent stopped rather than ending silently.
            appendNotice(`Turn ended: ${(reason as { kind: string }).kind}.`, 'warning')
            break
        }
        break
      }
      default:
        break
    }
  }

  const renderCompactionMarker = (): void => {
    chat.addChild(new Spacer(1))
    chat.addChild(new Text(palette.dim(COMPACTION_MARKER), 0, 0))
  }

  /**
   * Replay the human transcript from the append-only log. The model-visible
   * surface shadows compacted ranges, so it is not the source here: every
   * append-origin message stays rendered, and a replacement contributes at most
   * the compaction marker at its own log position.
   *
   * The `tool/call` pairing check has no live counterpart, because only replay
   * can meet an orphan: `tool/call` carries no `surfaceOp` of its own, so it
   * inherits transcript membership from the `assistant/message` that advertised
   * it, which the live listener has necessarily just rendered. A loaded log is a
   * replay boundary, so the pairing is re-derived here instead of assumed.
   */
  const rebuildTranscript = (populateHistory: boolean): void => {
    chat.clear()
    toolCards.clear()
    allToolCards.clear()
    contextCards.clear()
    assistantSteps.clear()
    streaming = undefined
    todo.update([])
    const transcriptCalls = transcriptToolCallIds(agent.session)
    for (const event of agent.session.snapshotEvents()) {
      if (isReplacementSurfaceEvent(event)) {
        if (isCompactCheckpoint(event)) renderCompactionMarker()
        continue
      }
      if (event.type === 'tool/call' && !transcriptCalls.has(event.data.callId)) continue
      renderEvent(event, { addHistory: populateHistory })
    }
    requestRender()
  }

  const questions = createQuestionQueue({
    ctx,
    resolved,
    palette,
    overlayManager,
    requestRender,
    isDisposed,
    writeTerminal: bytes => { runtime.terminal.write(bytes) },
    questionMaxHeight: () => {
      const width = runtime.terminal.columns
      const editorRows = editor.render(width).length
      return Math.max(1, Math.min(
        resolved.questionDialogMaxHeight,
        runtime.terminal.rows - editorRows,
      ))
    },
  })

  const approvals = createApprovalAnswerer({
    ctx,
    resolved,
    palette,
    overlayManager,
    requestRender,
    isDisposed,
    writeTerminal: bytes => { runtime.terminal.write(bytes) },
    agentLabel: subject => subject === agent ? 'main' : subagentLabel(ctx, agent, subject),
  })

  const resume = createResumeController({
    ctx,
    agent,
    runtime,
    resolved,
    palette,
    overlayManager,
    // Optional and independently mounted. Cordis transiently leaves this sibling
    // non-ACTIVE during command callbacks, so the non-strict read is intentional;
    // terminal fiber states still exclude failed, closing, and closed providers.
    sessionQuery: () => {
      const implementation = ctx.reflect._getImpl('sessionQuery', false)
      if (implementation === undefined || implementation.ctx.fiber.state >= FIBER_FAILED) return undefined
      return ctx.get('sessionQuery', false)
    },
    ui,
    editor,
    appendNotice,
    requestRender,
    isDisposed,
    agentStatus,
  })

  const shutdown = (exitProcess: boolean): Promise<void> => {
    shuttingDown ??= (async () => {
      disposed = true
      overlayManager.beginShutdown()
      modelController.resetContextResolution()
      clearStatus()
      for (const controller of commandControllers) controller.abort(new Error('TUI disposed'))
      commandControllers.clear()
      for (const controller of referenceControllers) controller.abort(new Error('TUI disposed'))
      referenceControllers.clear()
      await tuiServiceFiber?.dispose()
      tuiServiceFiber = undefined
      subagentSwitcher.dispose()
      questions.rejectAll()
      await overlayManager.dispose()
      modelController.clearOverlay()
      questions.unregister()
      approvals.unregister()
      await runtime.terminal.drainInput(100, 20)
      // preserveScreen: exit the alt-buffer WITHOUT dumping the whole rendered
      // transcript into the shell (the default stop() dumps it; the launcher
      // already captures the session). preserveScreen is pi-tui's hand-off-to-a-
      // successor-TUI path, so it does NOT reset the graphic rendition — and
      // `\x1b[?1049l` does not restore SGR across the buffer switch, so the
      // alt-screen's themed background would leak into the shell (a black band).
      // stop() already restores mouse/autowrap/bracketed-paste/kitty/cursor/raw;
      // SGR is the only residual, so reset it explicitly.
      ui.stop({ preserveScreen: true })
      runtime.terminal.write('\x1b[0m')
      if (exitProcess) {
        if (runtime.goodbyeMessage !== undefined) {
          runtime.terminal.write(`${palette.dim(displayText(runtime.goodbyeMessage))}\n`)
        }
        runtime.exit(0)
      }
    })()
    return shuttingDown
  }

  const requestExit = (): void => {
    if (agent.status === 'running') {
      agent.cancel({ kind: 'user' })
      appendNotice('Cancelling the active turn before exit…', 'warning')
      void agent.whenIdle().then(() => shutdown(true))
      return
    }
    void shutdown(true)
  }

  // dsh-tui uses a FIXED dark-optimised palette and deliberately does NOT probe
  // the terminal's color scheme. pi-tui's only probe is the `CSI ?996 n` DSR
  // query, whose asynchronous reply races terminal teardown: it can land after
  // `terminal.stop()` releases raw mode and then be echoed by the shell as a
  // stray `^[[?997;1n` just before the goodbye line on exit. That is a known
  // pi-tui teardown-drain class (earendil-works/pi #7294, #8184; the DA-fence
  // fix is unmerged in 0.85.1, and drainInput only idle-waits), and the DSR
  // reply is itself unreliable (#7770, #8603 — both closed no-action). Auto
  // light/dark adaptation is not worth that leak for a dark-optimised TUI, so
  // the query AND its `onTerminalColorSchemeChange` listener are intentionally
  // omitted. Do not re-add the query without the DA-fence teardown drain.
  const currentScheme: TerminalColorScheme = 'dark'

  const setToolsVisibility = (next: ToolCardVisibility): void => {
    toolsVisibility = next
    for (const card of allToolCards) card.setVisibility(toolsVisibility)
    // Hidden mode folds each turn's steps into one assistant message; other
    // modes restore the per-step Assistant headers.
    for (const turn of assistantSteps.keys()) applyTurnFolding(turn)
    appendNotice(`Tool cards ${toolsVisibility}.`)
  }

  const toggleTools = (): void => {
    setToolsVisibility(nextToolCardVisibility(toolsVisibility))
  }

  const setContextVisibility = (next: ContextVisibility): void => {
    contextVisibility = next
    for (const card of contextCards) card.setVisibility(next)
    appendNotice(`Context display ${next}.`)
  }

  const setReasoningFold = (fold: ReasoningFold): void => {
    reasoningFold = fold
    const activeStreaming = streaming
    rebuildTranscript(false)
    /* v8 ignore next -- the non-streaming command path is covered; this branch preserves an active stream across rebuild. */
    if (activeStreaming !== undefined) {
      streaming = activeStreaming
      streaming.setReasoningFold(reasoningFold)
      registerAssistantStep(activeStreaming)
      chat.addChild(activeStreaming)
      chat.addChild(activeStreaming.timing)
    }
    appendNotice(`Reasoning display ${reasoningFold}.`)
  }

  const runQuiet = createQuietCommand(
    { tools: resolved.toolCardVisibility, reasoning: resolved.reasoningFold, context: resolved.contextVisibility },
    () => ({ tools: toolsVisibility, reasoning: reasoningFold, context: contextVisibility }),
    setToolsVisibility,
    setReasoningFold,
    setContextVisibility,
  )

  // The selector and the argument grammar mutate the same closure state the
  // Alt+T and Alt+R cycles drive, so every entry converges.
  let detailsOverlay: TuiOverlaySession | undefined
  const showDetailsSelector = (): void => {
    void detailsOverlay?.close()
    const session = overlayManager.open({
      create: () => new DetailsDialog(
        toolsVisibility,
        reasoningFold,
        contextVisibility,
        palette,
        // Each Tab applies immediately; one dimension changes per call.
        (selection: DetailsSelection) => {
          if (selection.reasoning !== reasoningFold) setReasoningFold(selection.reasoning)
          if (selection.tools !== toolsVisibility) setToolsVisibility(selection.tools)
          if (selection.context !== contextVisibility) setContextVisibility(selection.context)
        },
        () => { void session.close() },
      ),
      options: { width: resolved.detailsDialogWidth, anchor: 'center', margin: 1 },
    })
    detailsOverlay = session
    void session.closed.then(() => {
      if (detailsOverlay === session) detailsOverlay = undefined
    })
    requestRender()
  }

  let cardsOverlay: TuiOverlaySession | undefined
  const showCards = (): void => {
    void cardsOverlay?.close()
    const width = cardsOverlayWidth(runtime.terminal.columns)
    const session = overlayManager.open({
      create: host => new CardsOverlay(
        [...allToolCards], width, () => runtime.terminal.rows, palette,
        () => host.invalidate(), () => host.close(),
      ),
      options: { width, maxHeight: '80%', anchor: 'center', margin: 1 },
    })
    cardsOverlay = session
    void session.closed.then(() => {
      if (cardsOverlay === session) cardsOverlay = undefined
    })
    requestRender()
  }

  // `/details` names the same transcript-detail state the Alt+T cycle and
  // Alt+R cycle mutate, so a user can jump to a mode without cycling.
  const runDetails = (rawInput: string): CommandResult => {
    if (rawInput.trim() === '') {
      showDetailsSelector()
      return { kind: 'success' }
    }
    return applyDetailsArguments(rawInput, setToolsVisibility, setReasoningFold, setContextVisibility)
  }

  const showHelp = (): void => {
    const commandLines = ctx.commands.list(agent).map((command) => {
      const input = command.input === undefined ? '' : ` ${command.input.hint}`
      return `/${command.name}${input} — ${command.description}`
    })
    chat.addChild(new Spacer(1))
    chat.addChild(new Text(palette.bold(palette.accent('Keyboard shortcuts')), 0, 0))
    chat.addChild(new Text([
      'Enter send • Shift/Alt+Enter newline • Up/Down prompt history',
      'Esc cancel turn • Alt+T cycle cards • Alt+R cycle reasoning • Alt+C cycle context • Ctrl+T or /cards browse full cards • Ctrl+L redraw',
      'Shift+Tab cycle permission (model picker: cycle effort)',
      'Ctrl+G or /agents browse child agents · ↑/↓ select · Enter view · Esc back',
      'Ctrl+C cancel while running; clear input or exit while idle • Ctrl+D exit',
      '',
      ...commandLines,
      '/skill:<name> [instructions] — load a skill into the conversation',
    ].map(line => palette.dim(line)).join('\n'), 0, 0))
    requestRender()
  }

  const showPalette = (): void => {
    chat.addChild(new Spacer(1))
    chat.addChild(new Text(
      renderPalette(palette, currentScheme, resolved.theme.color).join('\n'), 0, 0,
    ))
    requestRender()
  }

  const showStatus = async (signal: AbortSignal): Promise<void> => {
    const assembly = await ctx.systemPrompt.assemble(assembleContextFor(agent, signal))
    /* v8 ignore next -- disposal during the awaited assembly is covered by command-owner teardown tests. */
    if (disposed) return
    /* v8 ignore next -- SystemPrompt always emits at least its required base section. */
    const systemPrompt = displayText(renderPrompt(assembly)) || '(empty)'
    const registeredTools = assembly.tools.map(tool => displayText(tool.name)).join(', ') || '(none)'
    const events = agent.session.snapshotEvents()
    const latestActivity = lastActivityTime(events) ?? agent.session.header.createdAt
    const usedContext = Math.max(0, Math.round(ctx.tokenMeter.measure(agent.session).totalTokens))
    let context = `${formatDiagnosticNumber(usedContext)} used · capacity unknown`
    const contextWindow = modelController.contextWindow()
    if (contextWindow !== undefined) {
      const contextPercent = Math.round(usedContext / contextWindow * 100)
      context = `${diagnosticMeter(contextPercent, palette)} ${String(contextPercent)}% used (${formatDiagnosticNumber(usedContext)} / ${formatDiagnosticNumber(contextWindow)})`
    }
    const rate = cacheHitRate(tokens)
    const turns = events.filter(event => event.type === 'turn/start').length
    const steps = events.filter(event => event.type === 'step/start').length
    const toolCalls = events.filter(event => event.type === 'tool/call').length
    const selected = agent.model.current()
    const model = selected === undefined ? 'unset' : displayText(targetLabel(selected))
    const effort = selected === undefined
      ? 'unset'
      : selected.reasoningEffort === undefined
        ? 'default'
        : displayText(selected.reasoningEffort)
    const groups: readonly (readonly StatusCardRow[])[] = [
      [
        ['Session', displayText(agent.session.id)],
        ['Title', displayText(sessionTitle ?? 'untitled')],
        ['Directory', displayText(cwd)],
        ['Model', `${model} ${palette.dim(`(effort ${effort}; reasoning ${reasoningFold})`)}`],
        ['Permission', displayText(permissionController.current())],
      ],
      [
        ['Agent', [
          agent.status,
          formatDiagnosticCount(events.length, 'event'),
          formatDiagnosticCount(turns, 'turn'),
          formatDiagnosticCount(steps, 'step'),
          formatDiagnosticCount(toolCalls, 'tool call'),
        ].join(' · ')],
      ],
      [
        ['Tokens', `${formatDiagnosticNumber(tokens.input)} input + ${formatDiagnosticNumber(tokens.output)} output`],
        ['KV cache', rate === undefined
          ? `n/a (${formatDiagnosticNumber(tokens.cacheRead)} read + ${formatDiagnosticNumber(tokens.cacheWrite)} write)`
          : `${diagnosticMeter(rate, palette)} ${String(rate)}% hit (${formatDiagnosticNumber(tokens.cacheRead)} read + ${formatDiagnosticNumber(tokens.cacheWrite)} write)`],
        ['Context', context],
      ],
      [
        ['Created', formatDiagnosticTime(agent.session.header.createdAt)],
        ['Active', formatDiagnosticTime(latestActivity)],
      ],
    ]
    const card = new StatusCardComponent(groups, palette)
    chat.addChild(new Spacer(1))
    chat.addChild(card)
    chat.addChild(new Spacer(1))
    chat.addChild(new Text(palette.bold(palette.accent('System prompt')), 0, 0))
    chat.addChild(new Text(systemPrompt, 0, 0))
    chat.addChild(new Spacer(1))
    chat.addChild(new Text(palette.bold(palette.accent('Registered tools')), 0, 0))
    chat.addChild(new Text(registeredTools, 0, 0))
    requestRender()
  }

  // Skill listing is async while `createTuiChat` is synchronous, so the TUI
  // retains the last complete invocation-neutral catalog for synchronous
  // editor completion, filters it for user invocation, and refreshes it after
  // registry invalidation.
  let skillCommands: SlashCommand[] = []
  let skillCommandScan = 0
  const refreshCommandAutocomplete = (): void => {
    const base = new CombinedAutocompleteProvider(
      [
        ...ctx.commands.list(agent).map(command => ({
          name: command.name,
          description: command.description,
          ...(command.input === undefined ? {} : { argumentHint: command.input.hint }),
        })),
        ...skillCommands,
      ],
      agent.session.header.cwd ?? process.cwd(),
    )
    const sessionReferences = ctx.get('sessionReferenceResolver')
    editor.setAutocompleteProvider(new ReferenceAutocompleteProvider(
      base,
      fileSearch,
      sessionReferences,
      agent,
    ))
  }
  const refreshVisibleSlashAutocomplete = (): void => {
    const cursor = editor.getCursor()
    const textBeforeCursor = editor.getLines().slice(cursor.line, cursor.line + 1).join('').slice(0, cursor.col)
    if (cursor.line === 0 && textBeforeCursor.startsWith('/') && !textBeforeCursor.includes(' ')) {
      // pi-tui's provider setter closes an existing menu but does not query
      // the replacement for the current draft. Tab in a slash-name context
      // only requests suggestions, so it refreshes without editing the text.
      editor.handleInput('\t')
    }
  }
  const disposeCommandChanges = ctx.on('commands/change', refreshCommandAutocomplete)
  refreshCommandAutocomplete()

  const refreshSkillCommands = (service: SkillRegistry): void => {
    const scan = ++skillCommandScan
    service.snapshot({ cwd, signal: skillAbort.signal }).then(
      (snapshot) => {
        if (disposed || scan !== skillCommandScan || !snapshot.complete) return
        const invocable = snapshot.skills.filter(skill => skill.invocation.userInvocable)
        // The argument-hint slot shows in the menu but is never inserted on
        // selection, so it carries the skill's scope instead of an
        // instructions placeholder. `SkillSource` is open-ended; every
        // non-project source (user, custom, bundled, runtime, …) collapses
        // to `(user)`.
        skillCommands = invocable.map(skill => ({
          name: `skill:${skill.name}`,
          description: skill.description,
          argumentHint: skill.source.startsWith('project-') ? '(project)' : '(user)',
        }))
        refreshCommandAutocomplete()
        refreshVisibleSlashAutocomplete()
        requestRender()
      },
      () => {
        // Discovery failed or was aborted on dispose; keep the base slash
        // commands so autocomplete still works without skill entries.
      },
    )
  }
  const disposeSkillChanges = skills === undefined
    ? () => {}
    : ctx.on('skills/change', () => { refreshSkillCommands(skills) })
  if (skills !== undefined) refreshSkillCommands(skills)

  // The agent scope is minted by agent-loop and intentionally inherits only
  // that core plugin's dependencies. A child command producer declares its own
  // UI-service dependency while retaining the parent agent scope and lifetime.
  const commandFiber = agent.ctx.inject(['commands'], (commandCtx) => {
    commandCtx.commands.register({
      name: 'help',
      description: 'Show keyboard shortcuts and commands',
      handler: () => { showHelp(); return { kind: 'success' } },
    })
    commandCtx.commands.register({
      name: 'model',
      description: 'Show or switch this session\'s model',
      input: { hint: '[[provider/]model]' },
      handler: ({ rawInput }) => {
        modelController.queueModelCommand(rawInput)
        return { kind: 'success' }
      },
    })
    commandCtx.commands.register({
      name: 'clear',
      description: 'Clear the transcript view (session history is unchanged)',
      handler: () => { chat.clear(); requestRender(); return { kind: 'success' } },
    })
    commandCtx.commands.register({
      name: 'details',
      description: 'Select tool-card, reasoning, and context display',
      input: { hint: '[collapsed|expanded|hidden] [reasoning off|preview|full] [context hidden|collapsed|expanded]' },
      handler: ({ rawInput }) => runDetails(rawInput),
    })
    commandCtx.commands.register({
      name: 'quiet',
      description: 'Toggle conversation-only view and restore the prior details',
      input: { hint: '[on|off]' },
      handler: ({ rawInput }) => runQuiet(rawInput),
    })
    commandCtx.commands.register({
      name: 'cards',
      description: 'Browse full tool-card details without changing the transcript',
      handler: () => { showCards(); return { kind: 'success' } },
    })
    commandCtx.commands.register({
      name: 'agents',
      description: 'Browse direct child agents and read-only transcripts',
      handler: () => { void focusAgents(); return { kind: 'success' } },
    })
    commandCtx.commands.register({
      name: 'palette',
      description: 'Show every color and attribute role this terminal renders',
      handler: () => { showPalette(); return { kind: 'success' } },
    })
    commandCtx.commands.register({
      name: 'reload',
      description: 'EXPERIMENTAL (dev): re-read loader config files and apply the diff (idle only)',
      handler: () => { runReload(); return { kind: 'success' } },
    })
    commandCtx.commands.register({
      name: 'resume',
      description: 'List this workspace\'s resumable sessions',
      handler: () => { resume.showResume(); return { kind: 'success' } },
    })
    commandCtx.commands.register({
      name: 'status',
      description: 'Show session diagnostics, system prompt, and registered tools',
      handler: async ({ signal }) => { await showStatus(signal); return { kind: 'success' } },
    })
    const exitHandler = (): CommandResult => {
      requestExit()
      return { kind: 'success' }
    }
    commandCtx.commands.register({
      name: 'exit',
      description: 'Exit after the active turn reaches idle',
      handler: exitHandler,
    })
    commandCtx.commands.register({
      name: 'quit',
      description: 'Exit after the active turn reaches idle',
      handler: exitHandler,
    })
  })
  const fileReferencePromptFiber = agent.ctx.inject(['systemPrompt'], (promptCtx) => {
    promptCtx.systemPrompt.section({
      name: 'ui:tui-file-reference',
      order: 99,
      // Tool visibility can change dynamically or by agent scope. Empty
      // sections are omitted by renderPrompt, so guidance never names a tool
      // that this agent cannot call.
      text: () => agent.ctx.tools.get('read', agent) === undefined ? '' : FILE_REFERENCE_PROMPT,
    })
  })

  const runCommand = (text: string): Promise<void> => {
    const controller = new AbortController()
    commandControllers.add(controller)
    return ctx.commands.execute(agent, text, [], controller.signal).then(
      (execution) => {
        if (disposed) return
        if (execution === undefined) {
          appendNotice(`Unknown command: ${text}`, 'warning')
        } else if (execution.result.text !== undefined && execution.result.text !== '') {
          appendNotice(execution.result.text, execution.result.kind === 'error' ? 'error' : 'info')
        }
      },
      (error: unknown) => {
        if (!disposed) {
          appendNotice(`Command failed: ${errorChain(error)}`, 'error')
        }
      },
    ).finally(() => { commandControllers.delete(controller) })
  }

  const dispatchMessage = (content: ContentBlock[], attachedContext?: UserMessage): void => {
    if (disposed) {
      appendNotice(`Agent "${agent.id}" is disposed.`, 'error')
      return
    }
    if (agent.status === 'running') {
      // Steering is never subject to prompt admission; an attached snapshot
      // drains beside it at the same step boundary through the outbox.
      if (attachedContext !== undefined) {
        agent.inject(attachedContext)
      }
      const message = createUserMessage({ content, source: { kind: 'user' } })
      agent.steer(message)
      pendingSteering.add(message.id)
      refreshStatus()
      return
    }
    // Idle: the snapshot enters as injected model-facing context ahead of the
    // prompt. The old prompt-admission waterfall (`agent/prompt-submit`) no
    // longer exists; the inbox delivers both at the next turn.
    if (attachedContext !== undefined) agent.inject(attachedContext)
    agent.followup(createUserMessage({ content, source: { kind: 'user' } }))
  }

  /** Deliver a user turn to the agent: steer while running, send while idle, or report a disposed agent. */
  const deliver = (payload: string): void => {
    dispatchMessage([{ type: 'text', text: payload }])
  }

  /** Load a manually invoked skill and deliver its rendered body as a user turn, reporting lookup outcomes as notices. */
  const invokeSkill = (name: string, instructions: string): void => {
    if (skills === undefined) {
      appendNotice('Skills are not available in this session.', 'warning')
      return
    }
    const lookup = { cwd, signal: skillAbort.signal }
    const reportFailure = (error: unknown): void => {
      if (disposed) return
      appendNotice(`Skill "${name}" failed to load: ${errorChain(error)}`, 'error')
    }
    skills.list(lookup).then(
      (summaries) => {
        if (disposed) return
        const summary = summaries.find(skill => skill.name === name)
        if (summary === undefined) {
          appendNotice(`Unknown skill: ${name}`, 'warning')
          return
        }
        if (!summary.invocation.userInvocable) {
          appendNotice(`Skill "${name}" is not available for user invocation.`, 'warning')
          return
        }
        skills.get(name, lookup).then(
          (skill) => {
            if (disposed) return
            if (skill === undefined) {
              appendNotice(`Unknown skill: ${name}`, 'warning')
              return
            }
            if (!skill.invocation.userInvocable) {
              appendNotice(`Skill "${name}" is not available for user invocation.`, 'warning')
              return
            }
            deliver(renderSkillInvocation(skill, instructions))
          },
          reportFailure,
        )
      },
      reportFailure,
    )
  }

  // EXPERIMENTAL, dev-only: manually re-read every file-backed loader config
  // tree and apply the diff to the running app — the same path the HMR
  // watcher's config-change branch drives, minus the watcher. Useful when the
  // watcher misses an edit (replace-by-rename saves) or HMR is not mounted.
  // Module-source hot reload stays watcher-owned; this refreshes configs only.
  let reloadInFlight = false
  const runReload = (): void => {
    // Idle-only: a reload can dispose and re-mount entries mid-flight; doing
    // that under an active turn could tear tools or the adapter out from
    // under in-flight calls. Idleness is advisory (a send can race in after
    // the check), but it removes the common footgun.
    if (agent.status !== 'idle') {
      appendNotice(`/reload requires an idle agent (status: ${agent.status}).`, 'warning')
      return
    }
    // Re-entrancy guard: concurrent refreshes over a genuinely changed file
    // would race unmutexed tree updates (create/remove interleaving); one
    // reload at a time keeps the update pass single-writer.
    if (reloadInFlight) {
      appendNotice('A config reload is already running.', 'warning')
      return
    }

    // Optional-service lookup: the TUI must not depend on the Loader (tests
    // and embedders run without one), so `loader` stays out of `inject` and
    // is read through the non-throwing `ctx.get` accessor — a bare `ctx.loader`
    // proxy read would throw `cannot get property without inject` in a fiber.
    const loader = ctx.get('loader') as { entries(): Iterable<{ subtree?: { refresh?(): Promise<void> } }> } | undefined
    if (loader === undefined) {
      appendNotice('/reload needs the cordis Loader; this runtime has none.', 'warning')
      return
    }
    const refreshes: Promise<void>[] = []
    for (const entry of loader.entries()) {
      if (entry.subtree?.refresh !== undefined) refreshes.push(entry.subtree.refresh())
    }
    reloadInFlight = true
    appendNotice(`Reloading ${refreshes.length} config tree(s)… (experimental)`)
    // refresh() never rejects (it warns and keeps the running tree), so the
    // join can only fulfill; the catch arm guards a future contract change.
    void Promise.all(refreshes).then(() => {
      appendNotice('Config reload complete. Unchanged files were skipped; invalid files keep the running tree (see logs).')
    }).catch((error: unknown) => {
      appendNotice(`Config reload failed: ${errorChain(error)}`, 'error')
    }).finally(() => {
      reloadInFlight = false
    })
  }

  editor.onSubmit = (value: string) => {
    const text = value.trim()
    if (text === '') return
    const restoreSubmittedInput = (): void => {
      if (editor.getText() === '') editor.setText(value)
    }
    // `/skill:<name>` carries a colon, which the command registry's name
    // grammar rejects, so it is intercepted before generic command routing.
    if (text.startsWith(SKILL_COMMAND_PREFIX)) {
      recordHistory(value)
      editor.setText('')
      const { name: skillName, instructions } = parseSkillCommand(text)
      if (skillName === '') appendNotice('Usage: /skill:<name> [instructions]', 'warning')
      else invokeSkill(skillName, instructions)
      return
    }
    if (value.startsWith('/')) {
      recordHistory(value)
      editor.setText('')
      runCommand(value)
      return
    }
    let parsed: ReturnType<typeof parseSessionReferenceText>
    try {
      parsed = parseSessionReferenceText(text)
    } catch (error: unknown) {
      restoreSubmittedInput()
      appendNotice(`Invalid session reference: ${errorChain(error)}`, 'error')
      return
    }
    if (parsed.references.length === 0) {
      recordHistory(value)
      editor.setText('')
      dispatchMessage([{ type: 'text', text: parsed.text }])
      return
    }
    const sessionReferences = ctx.get('sessionReferenceResolver')
    if (sessionReferences === undefined) {
      restoreSubmittedInput()
      appendNotice('Session reference capability unavailable.', 'error')
      return
    }
    // Previews are sized for the next step's route; with none the turn could not run, so keep the input.
    const route = nextStepRoute(agent.model)
    if (route === undefined) {
      restoreSubmittedInput()
      appendNotice(NO_MODEL_NOTICE, 'warning')
      return
    }
    const controller = new AbortController()
    referenceControllers.add(controller)
    editor.disableSubmit = true
    void sessionReferences.prepare(
      agent,
      [{ type: 'text', text: parsed.text }],
      parsed.references,
      route,
      controller.signal,
    ).then((prepared) => {
      if (disposed) return
      recordHistory(value)
      if (editor.getText() === value) editor.setText('')
      // The snapshot travels with the prompt so a blocking admission hook
      // discards them together — see dispatchMessage's attached-context path.
      dispatchMessage(prepared.content, prepared.additionalContext)
    }, (error: unknown) => {
      if (!disposed && !controller.signal.aborted) {
        restoreSubmittedInput()
        appendNotice(`Session reference failed: ${errorChain(error)}`, 'error')
      }
    }).finally(() => {
      referenceControllers.delete(controller)
      editor.disableSubmit = false
      requestRender()
    })
  }

  const removeInputListener = ui.addInputListener((data) => {
    const action = composerAction(keymap, data, overlayManager.hasActiveOverlay() || childViewKeys.focused)
    if (action === undefined) return undefined
    switch (action) {
      case 'cards': showCards(); break
      case 'tools': toggleTools(); break
      case 'reasoning': setReasoningFold(nextReasoningFold(reasoningFold)); break
      case 'context': setContextVisibility(nextContextVisibility(contextVisibility)); break
      case 'redraw': ui.invalidate(); ui.requestRender(true); break
      case 'cancel':
        if (!cancelRunningTurn(agent)) return undefined
        break
      case 'interruptOrExit':
        if (agent.status === 'running') agent.cancel({ kind: 'user' })
        else if (editor.getText() !== '') editor.setText('')
        else requestExit()
        break
      case 'exit':
        if (agent.status === 'running') appendNotice('Cancel the active turn before exiting.', 'warning')
        else requestExit()
        break
      case 'cyclePermission':
        void permissionController.cycle().then(
          () => { if (!disposed) requestRender() },
          () => { if (!disposed) appendNotice('Permission change failed.', 'error') },
        )
        break
      case 'agents':
        void focusAgents()
        break
      case 'subagentPrev':
      case 'subagentNext':
      case 'subagentBack':
        return undefined // owned only by the focused strip
    }
    return { consume: true }
  })

  const disposeSessionEvents = ctx.on('session/event', (session, event) => {
    if (session !== agent.session) return
    if (event.type === 'tool/result') fileSearch.invalidate()
    recordEventUsage(tokens, event)
    if (event.type === 'turn/start' && runningStatus !== undefined) runningStatus.turn = event.data.turn
    // Track live standalone compaction state.
    if (event.type === 'compaction/start' && event.data.turn === null) {
      if (compacting === undefined) {
        const startedAt = now()
        compacting = {
          startedAt,
          timer: setInterval(renderStatus, STATUS_ANIMATION_INTERVAL_MS),
        }
        runtime.terminal.setProgress(true)
      }
      requestRender()
      return
    }
    if (event.type === 'compaction/end' && event.data.turn === null && compacting !== undefined) {
      const fadeOutGlyph = runningPhaseGlyph(livePhase, false, true)
      clearInterval(compacting.timer)
      compacting = undefined
      if (event.data.error !== undefined) {
        appendNotice(`Compaction failed: ${event.data.error}`, 'warning')
      }
      // A concurrently running turn owns the indicator. Keep its timer and
      // progress bit instead of letting the compaction fade clear that state.
      if (runningStatus === undefined && fadeOutGlyph !== undefined) beginFadeOut(fadeOutGlyph)
      requestRender()
      return
    }
    // A replacement mutates only the model surface, so the rendered transcript
    // keeps what it already showed; a landed summary checkpoint adds its marker.
    if (isReplacementSurfaceEvent(event)) {
      if (isCompactCheckpoint(event)) renderCompactionMarker()
      requestRender()
      return
    }
    renderEvent(event, { addHistory: false })
    requestRender()
  })
  const disposeAssistantStream = ctx.on('agent/assistant-stream', ({ agent: subject, frame }) => {
    if (subject !== agent) return
    onStreamFrame(frame)
  })
  const settlePendingSteering = (id: MessageId): void => {
    if (pendingSteering.delete(id)) refreshStatus()
  }
  const disposeDequeued = ctx.on('agent/inbox/claimed', ({ agent: subject, message }) => {
    if (subject === agent) settlePendingSteering(message.id)
  })
  const disposeDiscarded = ctx.on('agent/inbox/discarded', ({ agent: subject, message }) => {
    if (subject !== agent) return
    if (pendingSteering.delete(message.id)) refreshStatus()
  })
  const disposeStatus = ctx.on('agent/status', ({ agent: subject, status }) => {
    if (subject !== agent) return
    // Leaving 'running' ends the turn's status line; clear any badge so the
    // next running turn starts from zero (and a cancellation, which discards
    // the queue without logging drains, cannot strand a stale count).
    if (status !== 'running') pendingSteering.clear()
    setStatus(status)
  })
  const disposeError = ctx.on('agent/error', ({ agent: subject, turn, error }) => {
    if (subject !== agent) return
    liveErrors.add(String(turn))
    // Full cause chain: wrapper messages like `fetch failed` carry the
    // actionable transport detail on `cause`.
    appendNotice(errorChain(error), 'error')
  })
  const disposeAgent = ctx.on('agent/disposed', ({ agent: subject }) => {
    if (subject !== agent) return
    // The agent left the registry (e.g. an agent-loop-only reload) while the
    // TUI stays mounted. Retained agents accept deliveries after detachment, so
    // without this a later send would drive a zombie agent/session; mark
    // disposed so dispatchMessage reports it instead.
    // The hard clear also retires live compaction. A later compact/end is
    // intentionally presentation-silent: this disposal notice owns the
    // terminal outcome, and no animation may survive agent detachment.
    clearStatus()
    appendNotice(`Agent "${agent.id}" was disposed.`, 'warning')
    disposed = true
  })

  const detachListeners = (): void => {
    subagentSwitcher.dispose()
    skillAbort.abort()
    fileSearch.dispose()
    removeInputListener()
    disposeCommandChanges()
    disposeSkillChanges()
    disposePromptChanges()
    disposeDashboardChanges()
    for (const value of promptValues) value.dispose()
    stopBannerReveal()
    disposeSessionEvents()
    disposeAssistantStream()
    disposeDequeued()
    disposeDiscarded()
    disposeStatus()
    disposeError()
    disposeAgent()
    disposeHostDefault()
    modelController.detach()
  }

  // Sweep reveal of the whole banner: the header wipes in left-to-right over
  // ~BANNER_REVEAL_STEPS frames (started after `ui.start()` succeeds).
  // Configured subtitles skip it so deployments (and snapshot fixtures) stay
  // frame-deterministic.
  let revealTimer: ReturnType<typeof setInterval> | undefined
  const stopBannerReveal = (): void => {
    if (revealTimer === undefined) return
    clearInterval(revealTimer)
    revealTimer = undefined
    header.setRevealWidth(undefined)
  }
  const startBannerReveal = (): void => {
    if (config.welcome !== undefined) return
    const total = Math.max(1, runtime.terminal.columns)
    const step = Math.max(1, Math.ceil(total / BANNER_REVEAL_STEPS))
    let shown = 0
    header.setRevealWidth(0)
    revealTimer = setInterval(() => {
      shown += step
      if (shown >= total) {
        stopBannerReveal()
      } else {
        header.setRevealWidth(shown)
      }
      requestRender()
    }, BANNER_REVEAL_INTERVAL_MS)
  }

  rebuildTranscript(true)
  replayHistory = [...editor.history]
  const persistedHistory = refreshHistory()
  if (persistedHistory !== undefined && persistedHistory.length > 0) editor.replaceHistory(persistedHistory)
  const restoredGoal = foldGoal(agent.session.snapshotEvents()).goal
  /* v8 ignore next -- goal replay coverage lives with the goal seam; the TUI only formats its startup notice. */
  if (restoredGoal !== undefined && restoredGoal.phase !== 'complete') {
    appendNotice(
      `Goal restored (${restoredGoal.phase}) with automatic continuation disarmed. `
      + 'Human confirmation is required; send “继续” or run /goal resume.',
      'warning',
    )
  }
  setStatus(agent.status)
  try {
    ui.start()
  } catch (error: unknown) {
    disposed = true
    detachListeners()
    void Promise.all([
      commandFiber.dispose(),
      fileReferencePromptFiber.dispose(),
    ]).catch(
      /* v8 ignore next 2 -- command registration cleanup is non-throwing; this guards a future disposer regression */
      (cleanupError: unknown) => {
        ctx.logger.warn(`ui-tui: scoped cleanup after startup failure failed: ${errorChain(cleanupError)}`)
      },
    )
    clearStatus()
    questions.unregister()
    approvals.unregister()
    // start() can throw AFTER alt-screen activation — exit the alt-buffer; reset
    // SGR (preserveScreen skips it) so the shell is not left with the themed
    // background active. See the shutdown() site for the full rationale.
    ui.stop({ preserveScreen: true })
    runtime.terminal.write('\x1b[0m')
    throw error
  }
  tuiServiceFiber = ctx.inject([], (serviceCtx) => {
    new TuiExtensionServiceImpl(serviceCtx, agent, overlayManager)
  })
  startBannerReveal()

  // A launcher-seeded first turn (`dsh migrate`/`dsh upgrade`):
  // invoke the named skill exactly as a typed `/skill:<name>` would, once the
  // chat is live and the agent is idle. The launcher sets this only for a fresh
  // session, so there is no prior turn to collide with; invokeSkill reports an
  // unknown skill as a notice.
  if (config.initialSkill !== undefined) invokeSkill(config.initialSkill, '')

  return {
    async dispose(): Promise<void> {
      detachListeners()
      await shutdown(false)
      await Promise.all([
        commandFiber.dispose(),
        fileReferencePromptFiber.dispose(),
      ])
    },
  }
}

/**
 * Create or resume the root agent under the startup identity, then open the
 * pi-tui channel on it. dsh 0.3's agent-loop no longer starts configured
 * agents, so the TUI owns its root agent as dsh-headless does; the model-switch
 * notice joins in setup, before the agent is published.
 *
 * @param ctx - Context supplying the agent registry, startup identity, tools, and event stream.
 * @param config - Target agent and presentation configuration.
 * @param runtime - Terminal and process-exit boundary.
 */
export function mountTui(ctx: Context, config: Config, runtime: TuiRuntime): void {
  const sessionId = SessionId(config.sessionId ?? 'main')
  const startup = new AbortController()
  ctx.effect(() => () => { startup.abort() }, 'ui-tui startup')
  const setup = (agentCtx: Context): void => { installModelSelection(agentCtx) }
  const started = ctx.get('tuiStartup')?.resume === true
    ? ctx.agents.resume({ resumeSessionId: sessionId, agentOptions: {}, setup, signal: startup.signal })
    : ctx.agents.create({ sessionId, meta: { cwd: process.cwd() }, agentOptions: {}, setup, signal: startup.signal })
  started.then(() => {
    if (startup.signal.aborted) return
    ctx.effect(() => {
      const controller = createTuiChat(ctx, config, runtime)
      return () => controller.dispose()
    }, 'ui-tui')
  }, (error: unknown) => {
    if (startup.signal.aborted) return
    runtime.terminal.write(displayText(`ui-tui: session "${sessionId}" failed to start: ${errorChain(error)}\n`))
    runtime.exit(1)
  })
}

const ROOT_DISPOSE_TIMEOUT_MS = 5_000

/**
 * Dispose the whole application before process exit, with a bounded fallback.
 * @param ctx - The TUI plugin context whose root owns sibling resources.
 * @param code - Process status to report.
 * @param exit - Exit boundary, replaceable by tests.
 */
export function disposeRootAndExit(
  ctx: Context,
  code: number,
  exit: (status: number) => void = (status) => { process.exit(status) },
): void {
  let exited = false
  const exitOnce = (): void => {
    if (exited) return
    exited = true
    exit(code)
  }
  const timeout = setTimeout(exitOnce, ROOT_DISPOSE_TIMEOUT_MS)
  void ctx[Context.root].fiber.dispose().then(
    () => { clearTimeout(timeout); exitOnce() },
    () => { clearTimeout(timeout); exitOnce() },
  )
}

/** Cordis entry point using the process terminal; explicit TUI composition requires a TTY pair. */
/* v8 ignore start -- production process wiring; fake-terminal tests cover mountTui/createTuiChat,
   and apps/cli PTY smokes cover the real entry */
export function apply(ctx: Context, config: Config): void {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('ui-tui: both stdin and stdout must be TTYs; use the one-shot @deepseek-ai/dsh-cli-demo app for pipes')
  }
  // Truecolor is a terminal capability, so detect it here at the process
  // boundary from COLORTERM; an explicit theme value still wins.
  const truecolor = config.theme?.truecolor ?? ['truecolor', '24bit'].includes(process.env.COLORTERM ?? '')
  const resumeHost = ctx.get('tuiResumeHost')
  // The exit resume-hint is built from the launcher-owned `resumeHint` template
  // (schema-defaulted to the stock command) and the minted session id; an empty
  // template or an unminted session prints nothing.
  const goodbyeMessage = formatResumeHint(config.resumeHint, ctx.get('tuiStartup')?.sessionId)
  // The launcher seeds a guided fresh session's first turn through this key; a
  // config value still wins. Consumed in createTuiChat via config.initialSkill.
  const initialSkill = config.initialSkill ?? ctx.get('tuiInitialSkill')
  mountTui(ctx, Object.assign(
    {},
    config,
    { theme: Object.assign({}, config.theme, { truecolor }) },
    initialSkill === undefined ? {} : { initialSkill },
  ), {
    terminal: new ProcessTerminal(),
    exit: (code) => { disposeRootAndExit(ctx, code) },
    ...resumeHost === undefined ? {} : { handoffResume: (sessionId, cwd) => resumeHost.handoff(sessionId, cwd) },
    ...goodbyeMessage === undefined ? {} : { goodbyeMessage },
  })
}
/* v8 ignore stop */
