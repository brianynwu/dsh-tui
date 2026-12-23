/**
 * The terminal approval answerer: only an explicit Allow on the active dialog of a live request grants; every
 * other path fails closed onto the closed outcome vocabulary.
 */
import { describe, expect, it, vi } from 'vitest'
import type { Component } from '@earendil-works/pi-tui'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ApprovalOutcome } from '@deepseek-ai/dsh-user-approval'
import type { ApprovalRequestEvent } from '@deepseek-ai/dsh-user-approval/types'
import { createApprovalAnswerer } from '../src/chat/approval.ts'
import { subagentLabel } from '../src/chat/subagents.ts'
import { QUESTION_OSC9 } from '../src/chat/notify.ts'
import { TuiOverlayManager } from '../src/extension/overlay-manager.ts'
import type { TuiTheme } from '../src/extension/types.ts'
import { createPalette } from '../src/components/theme.ts'
import { resolveTuiConfig } from '../src/config.ts'

const ENTER = '\r'
const ESC = '\x1b'
const TAB = '\t'
const RIGHT = '\x1b[C'
const LEFT = '\x1b[D'
const ENTER_RELEASE = '\x1b[13;1:3u'

const main = { id: 'main-session-1' } as Agent
const child = { id: 'child-1' } as Agent
const flush = async (): Promise<void> => { for (let i = 0; i < 5; i += 1) await Promise.resolve() }

type Answer = (request: ApprovalRequestEvent, next: () => Promise<ApprovalOutcome>) => Promise<ApprovalOutcome>

function harness(options: { failShow?: boolean } = {}) {
  let answer: Answer | undefined
  const unregister = vi.fn()
  const info = vi.fn()
  const ctx = {
    on: vi.fn((name: string, callback: Answer) => {
      if (name === 'approval/request') answer = callback
      return unregister
    }),
    logger: { info },
  } as unknown as Context
  let shown: Component | undefined
  const reportError = vi.fn()
  const overlays = new TuiOverlayManager({
    viewport: () => ({ columns: 80, rows: 24 }),
    theme: () => ({} as TuiTheme),
    display: text => text,
    show: (component) => {
      if (options.failShow === true) throw new Error('terminal gone')
      shown = component
      return { hide: () => { if (shown === component) shown = undefined } }
    },
    invalidate: () => {},
    reportError,
  })
  const writes: string[] = []
  const answerer = createApprovalAnswerer({
    ctx,
    resolved: resolveTuiConfig(undefined),
    palette: createPalette(false),
    overlayManager: overlays,
    requestRender: () => {},
    isDisposed: () => false,
    writeTerminal: (bytes) => { writes.push(bytes) },
    agentLabel: agent => agent === main ? 'main' : `research (${agent.id})`,
  })
  const next = vi.fn(async (): Promise<ApprovalOutcome> => 'allowed-once')
  /** Put one request to the registered answerer and track its outcome. */
  const ask = (request: Partial<ApprovalRequestEvent> = {}) => {
    if (answer === undefined) throw new Error('no approval/request listener')
    const tracked: { outcome?: ApprovalOutcome } = {}
    void answer({ agent: main, toolName: 'bash', ...request }, next).then((outcome) => { tracked.outcome = outcome })
    return tracked
  }
  const press = (...keys: string[]): void => { for (const key of keys) shown?.handleInput?.(key) }
  const screen = (): string => shown?.render(80).join('\n') ?? ''
  return { ask, press, screen, shown: () => shown, overlays, next, writes, info, reportError, unregister, answerer }
}

describe('approval answerer: the grant path', () => {
  it('grants once only after a focus move and Enter on Allow', async () => {
    for (const move of [RIGHT, LEFT, TAB]) {
      const h = harness()
      const request = h.ask({ callId: 'c1' } as Partial<ApprovalRequestEvent>)
      h.press(move, ENTER)
      await flush()
      expect(request.outcome).toBe('allowed-once')
      expect(h.shown()).toBeUndefined()
      expect(h.info).toHaveBeenCalledWith('ui-tui: approval allowed-once callId=c1')
    }
  })

  it('rejects Enter on the initial focus, Enter back on Reject, and Esc', async () => {
    const h = harness()
    const initial = h.ask()
    h.press(ENTER)
    await flush()
    expect(initial.outcome).toBe('rejected')
    const back = h.ask()
    await flush()
    h.press(TAB, TAB, ENTER)
    await flush()
    expect(back.outcome).toBe('rejected')
    const escaped = h.ask()
    await flush()
    h.press(RIGHT, ESC)
    await flush()
    expect(escaped.outcome).toBe('rejected')
  })

  it('ignores letter keys and an Enter release', async () => {
    const h = harness()
    const request = h.ask()
    h.press(RIGHT, 'a', 'y', ENTER_RELEASE)
    await flush()
    expect(request.outcome).toBeUndefined()
    expect(h.shown()).toBeDefined()
    h.press(ESC)
    await flush()
    expect(request.outcome).toBe('rejected')
  })

  it('settles once: a second answer on the same dialog changes nothing', async () => {
    const h = harness()
    const request = h.ask()
    const dialog = h.shown()
    h.press(RIGHT, ENTER)
    dialog?.handleInput?.(ESC)
    await flush()
    expect(request.outcome).toBe('allowed-once')
    expect(h.info).toHaveBeenCalledTimes(1)
  })
})

describe('approval answerer: FIFO and stale dialogs', () => {
  it('answers two requests in order, and a key on the settled dialog never reaches the next', async () => {
    const h = harness()
    const first = h.ask({ toolName: 'first' })
    const second = h.ask({ toolName: 'second' })
    expect(h.screen()).toContain('first')
    const stale = h.shown()
    h.press(ENTER)
    stale?.handleInput?.(TAB)
    stale?.handleInput?.(ENTER)
    await flush()
    expect(first.outcome).toBe('rejected')
    expect(second.outcome).toBeUndefined()
    expect(h.screen()).toContain('second')
    h.press(ENTER)
    await flush()
    expect(second.outcome).toBe('rejected')
  })
})

describe('approval answerer: fail-closed paths', () => {
  it('cancels an aborted active request and an aborted queued one', async () => {
    const h = harness()
    const activeAbort = new AbortController()
    const queuedAbort = new AbortController()
    const active = h.ask({ signal: activeAbort.signal })
    const queued = h.ask({ toolName: 'queued', signal: queuedAbort.signal })
    const third = h.ask({ toolName: 'third' })
    queuedAbort.abort()
    await flush()
    expect(queued.outcome).toBe('cancelled')
    activeAbort.abort()
    await flush()
    expect(active.outcome).toBe('cancelled')
    expect(h.screen()).toContain('third')
    expect(third.outcome).toBeUndefined()
  })

  it('cancels an already-aborted request without showing a dialog', async () => {
    const h = harness()
    const request = h.ask({ signal: AbortSignal.abort() })
    await flush()
    expect(request.outcome).toBe('cancelled')
    expect(h.shown()).toBeUndefined()
  })

  it('returns unavailable for the active and queued requests at shutdown, and for a request after it', async () => {
    const h = harness()
    const active = h.ask()
    const queued = h.ask()
    await h.overlays.dispose()
    await flush()
    expect(active.outcome).toBe('unavailable')
    expect(queued.outcome).toBe('unavailable')
    const late = h.ask()
    await flush()
    expect(late.outcome).toBe('unavailable')
  })

  it('returns unavailable when the dialog cannot be shown', async () => {
    const h = harness({ failShow: true })
    const request = h.ask()
    await flush()
    expect(request.outcome).toBe('unavailable')
    expect(h.reportError).toHaveBeenCalled()
  })

  it('claims every request and never calls next', async () => {
    const h = harness()
    h.ask()
    h.press(ESC)
    await flush()
    expect(h.next).not.toHaveBeenCalled()
    h.answerer.unregister()
    expect(h.unregister).toHaveBeenCalledTimes(1)
  })
})

describe('approval answerer: what the dialog shows', () => {
  it('shows a subagent label, the tool, the display reason and the call, and rings once', async () => {
    const h = harness()
    h.ask({ agent: child, toolName: 'bash', reason: 'raw reason', displayReason: { en: 'needs network' }, callId: 'call-7' } as Partial<ApprovalRequestEvent>)
    await flush()
    const screen = h.screen()
    expect(screen).toContain('research (child-1)')
    expect(screen).toContain('bash')
    expect(screen).toContain('needs network')
    expect(screen).not.toContain('raw reason')
    expect(screen).toContain('call-7')
    expect(h.writes).toEqual([QUESTION_OSC9])
  })

  it('falls back to the reason and escapes ESC, CSI and OSC bytes in every field', async () => {
    const h = harness()
    h.ask({ toolName: 'ba\x1b[2Jsh', reason: 'go\x1b]52;c;aGk=\x07 now' })
    await flush()
    const screen = h.screen()
    expect(screen).not.toMatch(/[\x1b\x07]/u)
    expect(screen).toContain('ba\\x1b[2Jsh')
    expect(screen).toContain('go\\x1b]52;c;aGk=\\x07 now')
    const display = harness()
    display.ask({ displayReason: { en: 'x\x9b31m' } })
    await flush()
    expect(display.screen()).not.toMatch(/[\x1b\x07\x9b]/u)
  })

  it('logs the outcome and the call only, never the reason', async () => {
    const h = harness()
    h.ask({ reason: 'secret plan', callId: 'c9' } as Partial<ApprovalRequestEvent>)
    h.press(ESC)
    await flush()
    expect(h.info.mock.calls).toEqual([['ui-tui: approval rejected callId=c9']])
  })
})

describe('subagent labels for the dialog', () => {
  it('pairs a direct child\'s catalog label with its id, else shows the id', () => {
    const withCatalog = (catalog: unknown) => ({
      sessionProjections: { getProjections: () => catalog },
    }) as unknown as Context
    const listed = withCatalog({ values: { subagentCatalog: [{ id: 'child-1', createdAt: 1, mode: 'one-shot', label: 'research' }] } })
    const mainAgent = { id: 'main-session-1', session: {} } as Agent
    expect(subagentLabel(listed, mainAgent, child)).toBe('research (child-1)')
    expect(subagentLabel(listed, mainAgent, { id: 'grandchild' } as Agent)).toBe('grandchild')
    expect(subagentLabel(withCatalog({ error: new Error('unreadable') }), mainAgent, child)).toBe('child-1')
  })
})
