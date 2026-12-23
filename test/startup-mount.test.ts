/**
 * mountTui on dsh 0.3: the TUI creates or resumes its root agent itself (agent-loop no longer starts configured
 * agents), installs the model-switch notice in setup, and reports a failed start with exit 1.
 */
import { describe, it, expect, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { TuiRuntime } from '../src/runtime.ts'
import { mountTui, type Config } from '../src/index.ts'

const flush = async (): Promise<void> => { for (let i = 0; i < 5; i += 1) await Promise.resolve() }

function harness(resume: boolean, started: Promise<unknown>) {
  const create = vi.fn(() => started)
  const resumeAgent = vi.fn(() => started)
  const effect = vi.fn()
  const ctx = {
    get: (key: string) => key === 'tuiStartup' ? { sessionId: 'main-session-1', resume } : undefined,
    agents: { create, resume: resumeAgent },
    effect,
  } as unknown as Context
  const write = vi.fn()
  const exit = vi.fn()
  const runtime = { terminal: { write }, exit } as unknown as TuiRuntime
  mountTui(ctx, { sessionId: 'main-session-1' } as Config, runtime)
  const labels = (): unknown[] => effect.mock.calls.map(call => call[1])
  /** Run the startup effect's disposer, as plugin disposal would. */
  const dispose = (): void => { (effect.mock.calls[0] as unknown as [() => () => void])[0]()() }
  return { create, resumeAgent, write, exit, labels, dispose }
}

describe('mountTui owns the root agent (dsh 0.3)', () => {
  it('creates a fresh session under the startup id and opens the chat once it resolves', async () => {
    const { create, resumeAgent, exit, labels } = harness(false, Promise.resolve({ agent: {} }))
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'main-session-1', meta: { cwd: process.cwd() }, agentOptions: {},
    }))
    expect(resumeAgent).not.toHaveBeenCalled()
    await flush()
    expect(labels()).toEqual(['ui-tui startup', 'ui-tui'])
    expect(exit).not.toHaveBeenCalled()
  })

  it('resumes the startup id when the launch asked to resume', () => {
    const { create, resumeAgent } = harness(true, Promise.resolve({ agent: {} }))
    expect(resumeAgent).toHaveBeenCalledWith(expect.objectContaining({ resumeSessionId: 'main-session-1', agentOptions: {} }))
    expect(create).not.toHaveBeenCalled()
  })

  it('reports a failed start and exits 1 without opening the chat', async () => {
    const { write, exit, labels } = harness(true, Promise.reject(new Error('no such session')))
    await flush()
    expect(write).toHaveBeenCalledWith('ui-tui: session "main-session-1" failed to start: no such session\n')
    expect(exit).toHaveBeenCalledWith(1)
    expect(labels()).toEqual(['ui-tui startup'])
  })

  it('stays silent when the plugin is disposed before the start settles', async () => {
    const { create, write, exit, labels, dispose } = harness(false, Promise.reject(new Error('owner disposed')))
    const { signal } = (create.mock.calls[0] as unknown as [{ signal: AbortSignal }])[0]
    dispose()
    expect(signal.aborted).toBe(true)
    await flush()
    expect(write).not.toHaveBeenCalled()
    expect(exit).not.toHaveBeenCalled()
    expect(labels()).toEqual(['ui-tui startup'])
  })

  it('installs the model-switch notice in setup, before the agent is published', () => {
    const { create } = harness(false, new Promise(() => {}))
    const setup = (create.mock.calls[0] as unknown as [{ setup: (agentCtx: Context) => void }])[0].setup
    const on = vi.fn(() => () => {})
    setup({ on } as unknown as Context)
    expect(on).toHaveBeenCalledWith('agent/pre-step', expect.any(Function), { prepend: true })
  })
})
