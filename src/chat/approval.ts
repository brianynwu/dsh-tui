/**
 * Terminal approval answerer for the interactive chat channel. Claims every
 * `approval/request` in the TUI process, presents one approval dialog at a time
 * through the overlay manager's FIFO, and maps each way a dialog closes onto the
 * closed {@link ApprovalOutcome} vocabulary. Only an explicit Allow on the active
 * dialog of a live request grants; every other path fails closed.
 * @module @deepseek-ai/dsh-tui/chat/approval
 */

import {
  Key,
  isKeyRelease,
  matchesKey,
  truncateToWidth,
  wrapTextWithAnsi,
  type Component,
  type Focusable,
} from '@earendil-works/pi-tui'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ApprovalOutcome } from '@deepseek-ai/dsh-user-approval'
import type { ApprovalRequestEvent } from '@deepseek-ai/dsh-user-approval/types'
import type { TuiOverlayOutcome } from '../extension/types.ts'
import { displayInlineText, displayText } from '../components/text.ts'
import type { Palette } from '../components/theme.ts'
import type { ChatChannelDeps } from './channel.ts'
import { QuestionNotifier } from './notify.ts'

/** The dialog's two choices; Reject holds focus first. */
type ApprovalChoice = 'reject' | 'allow'

/** What one approval dialog shows, already taken from the request. */
export interface ApprovalPrompt {
  readonly agent: string
  readonly toolName: string
  readonly reason?: string
  readonly callId?: string
}

/**
 * The approval dialog: the request's fields and two choices. Focus starts on
 * Reject, so Allow takes a focus move (Left, Right or Tab) and then Enter; Enter
 * on Reject and Esc reject. Every other key, and every key release, is ignored.
 */
export class ApprovalDialog implements Component, Focusable {
  private choice: ApprovalChoice = 'reject'
  focused = false

  constructor(
    private readonly prompt: ApprovalPrompt,
    private readonly palette: Palette,
    private readonly answer: (outcome: 'allowed-once' | 'rejected') => void,
  ) {}

  invalidate(): void {}

  handleInput(data: string): void {
    if (isKeyRelease(data)) return
    if (matchesKey(data, Key.left) || matchesKey(data, Key.right) || matchesKey(data, Key.tab)) {
      this.choice = this.choice === 'reject' ? 'allow' : 'reject'
    } else if (matchesKey(data, Key.enter)) {
      this.answer(this.choice === 'allow' ? 'allowed-once' : 'rejected')
    } else if (matchesKey(data, Key.escape)) {
      this.answer('rejected')
    }
  }

  render(width: number): string[] {
    const { palette, prompt } = this
    const field = (label: string, value: string): string[] =>
      wrapTextWithAnsi(`${palette.dim(`${label}:`)} ${value}`, Math.max(1, width))
    const button = (choice: ApprovalChoice, label: string): string =>
      this.choice === choice ? palette.selected(` ${label} `) : ` ${label} `
    return [
      truncateToWidth(palette.bold(palette.warning('Approval needed')), width, ''),
      ...field('Agent', displayInlineText(prompt.agent)),
      ...field('Tool', displayInlineText(prompt.toolName)),
      ...prompt.reason === undefined ? [] : field('Reason', displayText(prompt.reason)),
      ...prompt.callId === undefined ? [] : field('Call', displayInlineText(prompt.callId)),
      '',
      truncateToWidth(`${button('reject', 'Reject')}  ${button('allow', 'Allow once')}`, width, ''),
      truncateToWidth(palette.dim('Tab/←/→ move · Enter choose · Esc reject'), width, ''),
    ]
  }
}

/** Collaborators the approval answerer needs from the chat channel. */
export interface ApprovalAnswererDeps extends ChatChannelDeps {
  /** Raw terminal write path, outside the render tree. */
  writeTerminal(bytes: string): void
  /** Display label of the requesting agent (root or subagent). */
  agentLabel(agent: Agent): string
}

/** Approval answerer for one chat channel. */
export interface ApprovalAnswerer {
  /** Remove the `approval/request` registration. */
  unregister(): void
}

/**
 * Map an overlay that closed before an answer onto the outcome vocabulary.
 * @param closed - the overlay manager's outcome.
 * @returns `cancelled` for a withdrawn request, else the fail-closed `unavailable`.
 */
function unanswered(closed: TuiOverlayOutcome): ApprovalOutcome {
  return closed.reason === 'aborted' ? 'cancelled' : 'unavailable'
}

/**
 * Register the terminal approval answerer for one chat channel. The overlay
 * manager owns the FIFO, the one active dialog, abort and disposal; this keeps
 * the dialog and the outcome mapping. Registered at chat start, after herdr's
 * boot-time pass-through listener, and never delegates to `next`.
 * @param deps - channel collaborators and overlay host.
 * @returns the controller used at shutdown to unregister.
 */
export function createApprovalAnswerer(deps: ApprovalAnswererDeps): ApprovalAnswerer {
  const { ctx, resolved, palette, overlayManager } = deps
  const notifier = new QuestionNotifier(deps.writeTerminal, resolved.notifications)

  const answerRequest = (request: ApprovalRequestEvent): Promise<ApprovalOutcome> => {
    const decided = Promise.withResolvers<ApprovalOutcome>()
    let settled = false
    const settle = (outcome: ApprovalOutcome): void => {
      if (settled) return
      settled = true
      ctx.logger.info(`ui-tui: approval ${outcome}${request.callId === undefined ? '' : ` callId=${request.callId}`}`)
      decided.resolve(outcome)
    }
    const prompt: ApprovalPrompt = {
      agent: deps.agentLabel(request.agent),
      toolName: request.toolName,
      ...request.displayReason?.en !== undefined
        ? { reason: request.displayReason.en }
        : request.reason === undefined ? {} : { reason: request.reason },
      ...request.callId === undefined ? {} : { callId: request.callId },
    }
    let session: ReturnType<typeof overlayManager.open>
    try {
      session = overlayManager.open({
        ...request.signal === undefined ? {} : { signal: request.signal },
        create: () => {
          const dialog = new ApprovalDialog(prompt, palette, (outcome) => {
            // A dialog answers only while it owns focus for its own live request.
            if (session.state !== 'active') return
            settle(outcome)
            void session.close()
          })
          // open() creates an immediately active dialog before its handle
          // exists; ring once the handle is assigned and still owns focus.
          queueMicrotask(() => {
            if (session.state === 'active' && !deps.isDisposed()) notifier.actionable(request)
          })
          return dialog
        },
        options: {
          width: resolved.questionDialogWidth,
          maxHeight: resolved.questionDialogMaxHeight,
        },
      }, 'inline')
    } catch {
      settle('unavailable')
      return decided.promise
    }
    void session.closed.then((closed) => { settle(unanswered(closed)) })
    deps.requestRender()
    return decided.promise
  }

  // Returning the outcome promise CLAIMS the request; the terminal is the one
  // answerer per deployment, so `next` is never called.
  const unregister = ctx.on('approval/request', (request, _next) => answerRequest(request))

  return {
    unregister(): void {
      notifier.dispose()
      unregister()
    },
  }
}
