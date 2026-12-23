/**
 * Model-selection sub-controller for the interactive chat channel: the queued
 * `/model` command, the keyboard model selector overlay with reasoning-effort
 * selection, and resolution of the selected model's context window. Owns the
 * context-window cache the prompt and status views read. Picks are recorded
 * through the Agent's {@link Model}, so they are durable per session.
 * @module @deepseek-ai/dsh-tui/chat/model-command
 */

import type { Agent, Model, ModelSelection } from '@deepseek-ai/dsh-agent'
import { errorChain, LlmError, type ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { TuiOverlaySession } from '../extension/types.ts'
import { displayText } from '../components/text.ts'
import {
  ModelDialog,
  readModelChoices,
  targetLabel,
  targetReasoningLabel,
  type ModelChoice,
  type ModelDialogSelection,
} from '../components/dialogs.ts'
import type { ChannelNotice, ChatChannelDeps } from './channel.ts'

/** Notice the composer shows when a message needs a route and no model is selected. */
export const NO_MODEL_NOTICE = 'No model selected; choose one with /model.'

/**
 * The provider and model the next step runs on, which `@session` previews are sized for.
 * @param model - the driven Agent's model.
 * @returns the route, or undefined when no model is selected.
 */
export function nextStepRoute(model: Pick<Model, 'current'>): { provider: string, model: string } | undefined {
  const selected = model.current()
  return selected === undefined ? undefined : { provider: selected.provider, model: selected.model }
}

/**
 * Fill an unset route from the host's published default (`modelProviderDefault`) through the Agent's live
 * options, the model's last fallback. It never calls `select`: a host default is not the session's choice, so
 * nothing is recorded, and a later `/model` pick wins.
 * @param agent - the driven Agent.
 * @param published - the host's `{ provider, model }` context value, if any.
 * @returns whether the options now carry the default.
 */
export function seedHostDefault(agent: Pick<Agent, 'model' | 'options'>, published: unknown): boolean {
  if (agent.model.current() !== undefined) return false
  const dflt = published as { provider?: unknown, model?: unknown } | null | undefined
  if (typeof dflt?.provider !== 'string' || typeof dflt.model !== 'string') return false
  agent.options.provider = dflt.provider
  agent.options.model = dflt.model
  return true
}

/** Collaborators the model controller needs from the chat channel. */
export interface ModelControllerDeps extends ChatChannelDeps, ChannelNotice {
  /** The driven Agent's model: the next step's route and its recorded picks. */
  readonly model: Model
}

/** Model-selection controller for one chat channel. */
export interface ModelController {
  /** Resolved context window of the selected model, or `undefined` if unknown. */
  contextWindow(): number | undefined
  /** Queue a `/model` command; empty argument opens the selector. */
  queueModelCommand(raw: string): void
  /** Drop the pending context-window resolution (shutdown). */
  resetContextResolution(): void
  /** Forget the tracked selector overlay (shutdown). */
  clearOverlay(): void
  /** Remove the adapter-registration listener (channel detach). */
  detach(): void
}

type ContextResolution =
  | { readonly kind: 'resolved'; readonly contextWindow: number | undefined }
  | { readonly kind: 'error'; readonly error: unknown }

/**
 * Build the model-selection controller for one chat channel.
 * @param deps - channel collaborators and the Agent's model.
 * @returns the controller wired to the channel's overlay and prompt views.
 */
export function createModelController(deps: ModelControllerDeps): ModelController {
  const { ctx, resolved, palette, overlayManager, model } = deps
  let contextWindow: number | undefined
  let contextResolution: Promise<ContextResolution> | undefined
  let modelOverlay: TuiOverlaySession | undefined
  let modelCommands = Promise.resolve()

  // Whether a resolution has SUCCEEDED for the current target (a window, or an
  // explicit no-window). Loader activation order is service-driven, so the TUI
  // can mount before a configured adapter plugin activates: the initial resolve
  // then rejects NO_ADAPTER and this stays false, so the `llm/adapters-updated`
  // listener re-tries on every topology commit UNTIL one succeeds. Gating that
  // retry on this stable flag — not on a transient "awaiting" flag armed only
  // after the async rejection lands — closes a race where an adapters-updated
  // event that fired before the flag was armed was dropped, leaving the adapter
  // registered but the window never resolved (a blank `${context}` for the
  // session). A hard (non-NO_ADAPTER) error sets it true to stop auto-retry (and
  // the one notice); a target change re-enters and clears it.
  let contextResolved = false

  const resolveContextWindow = (selected: ModelSelection | undefined): void => {
    contextWindow = undefined
    contextResolved = false
    const resolution: Promise<ContextResolution> = selected === undefined
      ? Promise.resolve({ kind: 'resolved', contextWindow: undefined } as const)
      : ctx.llm.resolveModelInfo(selected.provider, selected.model).then(
        info => ({ kind: 'resolved', contextWindow: info.context?.contextWindow } as const),
        (error: unknown) => ({ kind: 'error', error } as const),
      )
    contextResolution = resolution
    void resolution.then((result) => {
      if (contextResolution !== resolution) return
      if (result.kind === 'error') {
        // NO_ADAPTER is the transient pre-activation case: stay unresolved and
        // silent so the adapters-updated listener re-tries on the next commit.
        if (selected !== undefined && result.error instanceof LlmError && result.error.code === 'NO_ADAPTER') return
        // A hard error is surfaced once; mark resolved so topology churn does
        // not re-emit it. A later target change re-enters and clears the flag.
        contextResolved = true
        deps.appendNotice(`Could not resolve model context: ${errorChain(result.error)}`, 'error')
        return
      }
      contextResolved = true
      contextWindow = result.contextWindow
      deps.requestRender()
    })
  }
  // Re-resolve on any adapter topology change while the current target's window
  // is still unresolved — the commit that registers a late adapter is exactly
  // this event, and a fresh resolveContextWindow supersedes any pending one (the
  // `contextResolution !== resolution` guard drops the stale `.then`). Idempotent
  // once resolved. The disposer rides the channel's detachListeners() through
  // detach(), matching the sibling listeners.
  const disposeAdapterListener = ctx.on('llm/adapters-updated', () => {
    const current = model.current()
    if (deps.isDisposed() || contextResolved || current === undefined) return
    resolveContextWindow(current)
  })
  resolveContextWindow(model.current())

  const selectModel = (
    selected: ModelChoice,
    explicitReasoning?: { effort: ReasoningEffortId | undefined },
  ): void => {
    const current = model.current()
    const sameRoute = current?.provider === selected.provider && current.model === selected.model
    const reasoningEffort = explicitReasoning === undefined
      ? (sameRoute ? current?.reasoningEffort ?? selected.reasoning?.defaultEffort : selected.reasoning?.defaultEffort)
      : explicitReasoning.effort
    const selection: ModelSelection = {
      provider: selected.provider,
      model: selected.model,
      ...reasoningEffort === undefined ? {} : { reasoningEffort },
    }
    // Recorded even when it repeats the current route: a route from the options fallback (the host default) is
    // not the session's choice yet, and `select` drops a repeat of a recorded one.
    model.select(selection)
    if (sameRoute && current?.reasoningEffort === reasoningEffort) {
      const reasoning = targetReasoningLabel(selected, reasoningEffort)
      deps.appendNotice(`Model is already ${targetLabel(selected)}${reasoning === undefined ? '' : ` with reasoning effort ${displayText(reasoning)}`}.`)
      return
    }
    resolveContextWindow(selection)
    const reasoning = targetReasoningLabel(selected, reasoningEffort)
    deps.appendNotice([
      `Model selected: ${targetLabel(selected)}.`,
      ...reasoning === undefined ? [] : [`Reasoning effort: ${displayText(reasoning)}.`],
      'New steps will use it.',
    ].join(' '))
  }

  const showModelSelector = (choices: readonly ModelChoice[]): void => {
    const selected = model.current()
    const current = selected === undefined ? 'unset' : targetLabel(selected)
    if (choices.length === 0) {
      deps.appendNotice(`Current model: ${current}\nNo models are advertised by registered providers.`, 'warning')
      return
    }
    void modelOverlay?.close()
    const session = overlayManager.open({
      create: () => new ModelDialog(
        choices,
        selected,
        resolved.maxModelOptions,
        palette,
        (selection: ModelDialogSelection) => {
          void session.close()
          selectModel(selection.choice, { effort: selection.reasoningEffort })
        },
        () => { void session.close() },
      ),
      options: {
        width: resolved.modelDialogWidth,
        maxHeight: resolved.modelDialogMaxHeight,
        anchor: 'center',
        margin: 1,
      },
    })
    modelOverlay = session
    void session.closed.then(() => {
      if (modelOverlay === session) modelOverlay = undefined
    })
    deps.requestRender()
  }

  const handleModelCommand = async (raw: string): Promise<void> => {
    const choices = await readModelChoices(ctx, model.current())
    if (deps.isDisposed()) return
    const argument = raw.trim()
    if (argument === '') {
      showModelSelector(choices)
      return
    }
    const parts = argument.split(/\s+/u)
    if (parts.length > 2) {
      deps.appendNotice('Usage: /model [provider/]model', 'warning')
      return
    }

    let matches: ModelChoice[]
    if (parts.length === 2) {
      matches = choices.filter(choice => choice.provider === parts[0] && choice.model === parts[1])
    } else {
      const value = argument
      const qualified = choices.filter(choice => targetLabel(choice) === value)
      matches = qualified.length > 0 ? qualified : choices.filter(choice => choice.model === value)
    }
    if (matches.length === 0) {
      deps.appendNotice(`Unknown model: ${argument}. Run /model to list available models.`, 'warning')
      return
    }
    if (matches.length > 1) {
      deps.appendNotice(`Model "${argument}" is advertised by multiple providers; use /model <provider>/<model>.`, 'warning')
      return
    }
    const selected = matches[0]
    /* v8 ignore next -- a non-empty matches array always has index zero. */
    if (selected === undefined) return
    selectModel(selected)
  }

  return {
    contextWindow: () => contextWindow,
    queueModelCommand(raw: string): void {
      modelCommands = modelCommands.then(async () => {
        await handleModelCommand(raw)
      }).catch((error: unknown) => {
        if (!deps.isDisposed()) deps.appendNotice(`Could not read the model catalog: ${errorChain(error)}`, 'error')
      })
    },
    resetContextResolution(): void {
      contextResolution = undefined
    },
    clearOverlay(): void {
      modelOverlay = undefined
    },
    detach(): void {
      disposeAdapterListener()
    },
  }
}
