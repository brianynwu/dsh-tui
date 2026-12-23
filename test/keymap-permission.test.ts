import { describe, expect, it, vi } from 'vitest'
import type { Component } from '@earendil-works/pi-tui'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Session } from '@deepseek-ai/dsh-session'
import type { ApprovalOutcome } from '@deepseek-ai/dsh-user-approval'
import { createApprovalAnswerer } from '../src/chat/approval.ts'
import { TuiOverlayManager } from '../src/extension/overlay-manager.ts'
import type { TuiTheme } from '../src/extension/types.ts'
import { resolveTuiConfig } from '../src/config.ts'
import { TuiKeymap, cancelRunningTurn, composerAction, parseBinding, resolveKeymap } from '../src/chat/keymap.ts'
import { createPermissionModeController } from '../src/chat/permission-mode.ts'
import { createPalette } from '../src/components/theme.ts'

describe('composer keymap', () => {
  it('routes Alt display shortcuts in composer and child views without stealing modal input', () => {
    const keys = new TuiKeymap()
    expect(keys.resolve('\x14')).toBe('cards')
    expect(keys.resolve('\x1bt')).toBe('tools')
    expect(keys.resolve('\x1br')).toBe('reasoning')
    expect(keys.resolve('\x1bc')).toBe('context')
    expect(keys.resolve('\x1bt', 'subagentBrowser')).toBe('tools')
    expect(keys.resolve('\x1br', 'subagentBrowser')).toBe('reasoning')
    expect(keys.resolve('\x0f')).toBeUndefined()
    expect(keys.resolve('\x12')).toBeUndefined()
    expect(keys.resolve('\x1bc', 'subagentBrowser')).toBe('context')
    expect(keys.resolve('\x0c')).toBe('redraw')
    expect(keys.resolve('\x1b')).toBe('cancel')
    expect(keys.resolve('\x03')).toBe('interruptOrExit')
    expect(keys.resolve('\x04')).toBe('exit')
    expect(keys.resolve('\x1b[Z')).toBe('cyclePermission')
    expect(keys.resolve('\x1b[Z', 'modal')).toBeUndefined()
    expect(keys.resolve('\x1b', 'modal')).toBeUndefined()
    expect(keys.resolve('\x1bc', 'modal')).toBeUndefined()
  })

  it('remaps atomically and retains the prior safety routes on invalid reload', () => {
    const keys = new TuiKeymap({ cards: 'ctrl+b' })
    expect(keys.resolve('\x02')).toBe('cards')
    expect(() => keys.replace({ cards: 'ctrl+b', exit: 'ctrl+b' })).toThrow(/Duplicate/)
    expect(keys.resolve('\x04')).toBe('exit')
    expect(keys.resolve('\x02')).toBe('cards')
    expect(() => keys.replace({ cancel: '' })).toThrow()
    expect(keys.resolve('\x1b')).toBe('cancel')
  })

  it('rejects malformed, duplicate, unsupported and unknown bindings', () => {
    expect(parseBinding('shift+tab')).toBe('shift+tab')
    expect(parseBinding('ctrl+shift+pageUp')).toBe('shift+ctrl+pageUp')
    for (const input of ['ctrl+bogus', 'ctrl+ctrl+d', 'shift+escape', 'ctrl+', 'ctrl++']) {
      expect(() => parseBinding(input)).toThrow()
    }
    expect(() => resolveKeymap({ nonexistent: 'ctrl+x' })).toThrow(/Unknown/)
    expect(() => resolveKeymap({ cancel: 'esc', exit: 'escape' })).toThrow(/Duplicate/)
    expect(() => resolveKeymap({ context: 'left' })).toThrow(/Duplicate/)
  })
})

describe('composer cancel on Esc (L-248)', () => {
  const ESC_RELEASE = '\x1b[27;1:3u'
  const fakeAgent = (status: 'running' | 'idle') => {
    const cancels: unknown[] = []
    return { cancels, agent: { status, cancel: (reason: unknown) => { cancels.push(reason) } } }
  }
  const press = (keys: TuiKeymap, data: string, agent: Parameters<typeof cancelRunningTurn>[0]): boolean =>
    composerAction(keys, data) === 'cancel' && cancelRunningTurn(agent)

  it('an Esc press cancels a running turn as a user cancel; the kitty press form does too', () => {
    const keys = new TuiKeymap()
    for (const data of ['\x1b', '\x1b[27u', '\x1b[27;1:1u']) {
      const { cancels, agent } = fakeAgent('running')
      expect(press(keys, data, agent as never)).toBe(true)
      expect(cancels).toEqual([{ kind: 'user' }])
    }
  })

  it('the kitty Esc release resolves to no action and leaves a running turn alone', () => {
    const keys = new TuiKeymap()
    const { cancels, agent } = fakeAgent('running')
    expect(composerAction(keys, ESC_RELEASE)).toBeUndefined()
    expect(press(keys, ESC_RELEASE, agent as never)).toBe(false)
    expect(cancels).toEqual([])
  })

  it('with no turn running, neither the press nor the release cancels', () => {
    const keys = new TuiKeymap()
    for (const data of ['\x1b', ESC_RELEASE]) {
      const { cancels, agent } = fakeAgent('idle')
      expect(press(keys, data, agent as never)).toBe(false)
      expect(cancels).toEqual([])
    }
  })

  it('a release of another bound key triggers nothing while its press still resolves', () => {
    const keys = new TuiKeymap()
    expect(composerAction(keys, '\x1b[99;5:3u')).toBeUndefined()
    expect(composerAction(keys, '\x03')).toBe('interruptOrExit')
  })
})

describe('permission mode controller', () => {
  const session = {} as Session
  const palette = createPalette(false)

  it('reads core state on each view and cycles through the core command path', async () => {
    const names = ['read-only', 'workspace-write', 'danger-full-access']
    let current = names[0] as string
    const commands: string[] = []
    const controller = createPermissionModeController(
      { names, current: () => current }, session, palette,
      async command => { commands.push(command); current = command.slice('/permission '.length) },
      () => {},
    )
    expect(controller.label()).toContain('read-only')
    await Promise.all([controller.cycle(), controller.cycle()])
    expect(commands).toEqual(['/permission workspace-write', '/permission danger-full-access'])
    expect(controller.current()).toBe('danger-full-access')
    current = 'read-only' // external change: no fork-local shadow state
    expect(controller.label()).toContain('read-only')
    await controller.cycle()
    expect(commands.at(-1)).toBe('/permission workspace-write')
  })

  it('displays custom but requires explicit command selection before changing it', async () => {
    const commands: string[] = []
    const notices: string[] = []
    const controller = createPermissionModeController(
      { names: ['read-only', 'danger-full-access'], current: () => 'custom' },
      session, palette,
      async command => { commands.push(command) },
      notice => { notices.push(notice) },
    )
    expect(controller.label()).toContain('custom')
    await controller.cycle()
    expect(commands).toEqual([])
    expect(notices[0]).toContain('/permission <name>')
  })
})

describe('Esc on an approval dialog during a running turn', () => {
  it('rejects the request and the turn keeps running', async () => {
    let answer: ((request: object, next: () => Promise<ApprovalOutcome>) => Promise<ApprovalOutcome>) | undefined
    const ctx = {
      on: (_name: string, callback: typeof answer) => { answer = callback; return () => {} },
      logger: { info: () => {} },
    } as unknown as Context
    let shown: Component | undefined
    const overlays = new TuiOverlayManager({
      viewport: () => ({ columns: 80, rows: 24 }), theme: () => ({} as TuiTheme), display: text => text,
      show: (component) => { shown = component; return { hide: () => { shown = undefined } } },
      invalidate: () => {}, reportError: () => {},
    })
    createApprovalAnswerer({
      ctx, resolved: resolveTuiConfig(undefined), palette: createPalette(false), overlayManager: overlays,
      requestRender: () => {}, isDisposed: () => false, writeTerminal: () => {}, agentLabel: () => 'main',
    })
    const cancel = vi.fn()
    const agent = { status: 'running' as const, cancel }
    let outcome: ApprovalOutcome | undefined
    void answer?.({ agent: agent as unknown as Agent, toolName: 'bash' }, async () => 'allowed-once')
      .then((settled) => { outcome = settled })
    // The composer listener first, as src/index.ts routes it; a key it leaves unclaimed reaches the dialog.
    const keys = new TuiKeymap()
    const action = composerAction(keys, '\x1b', overlays.hasActiveOverlay())
    if (action === 'cancel') cancelRunningTurn(agent)
    else shown?.handleInput?.('\x1b')
    await Promise.resolve()
    expect(action).toBeUndefined()
    expect(outcome).toBe('rejected')
    expect(cancel).not.toHaveBeenCalled()
    expect(composerAction(keys, '\x1b', overlays.hasActiveOverlay())).toBe('cancel')
  })
})
