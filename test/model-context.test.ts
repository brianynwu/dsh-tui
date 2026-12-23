/**
 * Regression for the context-window resolution race in createModelController.
 *
 * The adapter can register AFTER the TUI mounts (service-driven activation), so
 * the initial resolveModelInfo rejects NO_ADAPTER. Resolution must recover on a
 * later `llm/adapters-updated` commit — INCLUDING the commit that fires before
 * the initial rejection has landed, which the previous `awaitingAdapter` gate
 * dropped (leaving `${context}` blank for the whole session).
 */
import { describe, it, expect, vi } from 'vitest'
import { LlmError } from '@deepseek-ai/dsh-llm'
import type { ModelSelection } from '@deepseek-ai/dsh-agent'
import {
  createModelController,
  nextStepRoute,
  NO_MODEL_NOTICE,
  seedHostDefault,
  type ModelControllerDeps,
} from '../src/chat/model-command.ts'

const WINDOW = 1_048_576

/** Flush pending microtasks so `.then` chains settle. */
const flush = async (): Promise<void> => { for (let i = 0; i < 5; i += 1) await Promise.resolve() }
/** Settle a queued `/model` command: the catalog read, the choice resolves, the pick. */
const settle = async (): Promise<void> => { for (let i = 0; i < 20; i += 1) await Promise.resolve() }

/**
 * The Agent's model as `createModelController` sees it: a recorded pick, else the options fallback.
 * @param options - the live options fallback.
 * @param recorded - an already recorded pick.
 */
function fakeModel(options: ModelSelection | undefined, recorded?: ModelSelection) {
  let pick = recorded
  return {
    current: () => pick ?? options,
    select: vi.fn((selection: ModelSelection) => { pick = selection }),
  }
}

function harness(
  resolveModelInfo: (p: string, m: string) => Promise<{ context?: { contextWindow?: number } }>,
  model = fakeModel(undefined, { provider: 'openrouter', model: 'm' }),
) {
  let adaptersUpdated: () => void = () => {}
  const ctx = {
    llm: {
      resolveModelInfo,
      listProviders: () => [{ id: 'openrouter' }],
      listModels: async () => [{ provider: 'openrouter', id: 'm', name: 'm' }, { provider: 'openrouter', id: 'm2', name: 'm2' }],
    },
    on: (event: string, handler: () => void) => {
      if (event === 'llm/adapters-updated') adaptersUpdated = handler
      return () => {}
    },
  }
  const deps = {
    ctx,
    model,
    appendNotice: vi.fn(),
    requestRender: vi.fn(),
    isDisposed: () => false,
  } as unknown as ModelControllerDeps
  const controller = createModelController(deps)
  return { controller, fireAdaptersUpdated: () => adaptersUpdated(), deps }
}

describe('createModelController context-window resolution', () => {
  it('recovers on a later adapters-updated after an initial NO_ADAPTER', async () => {
    let calls = 0
    const { controller, fireAdaptersUpdated } = harness(async () => {
      calls += 1
      if (calls === 1) throw new LlmError('no adapter yet', 'NO_ADAPTER')
      return { context: { contextWindow: WINDOW } }
    })
    await flush()
    expect(controller.contextWindow()).toBeUndefined() // still awaiting the adapter

    fireAdaptersUpdated()
    await flush()
    expect(controller.contextWindow()).toBe(WINDOW)
  })

  it('does not drop an adapters-updated that fires before the initial rejection lands', async () => {
    // The race: the commit that registers the adapter arrives while the first
    // resolveModelInfo is still pending. The fix retries whenever the window is
    // unresolved, so this event is honored rather than gated out.
    let calls = 0
    let releaseFirst: (v: { context?: { contextWindow?: number } }) => void = () => {}
    let rejectFirst: (e: unknown) => void = () => {}
    const { controller, fireAdaptersUpdated } = harness((_p, _m) => {
      calls += 1
      if (calls === 1) return new Promise((res, rej) => { releaseFirst = res; rejectFirst = rej })
      return Promise.resolve({ context: { contextWindow: WINDOW } })
    })
    // Fire the topology commit BEFORE the first call settles.
    fireAdaptersUpdated()
    await flush()
    // The second (post-commit) resolution supersedes and populates the window…
    expect(controller.contextWindow()).toBe(WINDOW)
    // …even if the first call later rejects: its stale `.then` is dropped.
    rejectFirst(new LlmError('late', 'NO_ADAPTER'))
    releaseFirst({ context: { contextWindow: 1 } })
    await flush()
    expect(controller.contextWindow()).toBe(WINDOW)
  })

  it('surfaces a hard error once and stops auto-retrying on topology churn', async () => {
    const { controller, fireAdaptersUpdated, deps } = harness(async () => {
      throw new LlmError('boom', 'AUTH')
    })
    await flush()
    expect(controller.contextWindow()).toBeUndefined()
    expect(deps.appendNotice).toHaveBeenCalledTimes(1)
    fireAdaptersUpdated()
    await flush()
    expect(deps.appendNotice).toHaveBeenCalledTimes(1) // not re-emitted
  })
})

describe('/model picks are durable per session (dsh 0.3)', () => {
  const resolves = async (): Promise<{ context?: { contextWindow?: number } }> => ({ context: { contextWindow: WINDOW } })

  it('records a pick through the model once, with its full selection', async () => {
    const model = fakeModel(undefined, { provider: 'openrouter', model: 'm' })
    const { controller, deps } = harness(resolves, model)
    controller.queueModelCommand('openrouter m2')
    await settle()
    expect(model.select.mock.calls).toEqual([[{ provider: 'openrouter', model: 'm2' }]])
    expect(deps.appendNotice).toHaveBeenCalledWith('Model selected: openrouter/m2. New steps will use it.')
  })

  it('records a pick that repeats a route only the options fallback names', async () => {
    const model = fakeModel({ provider: 'openrouter', model: 'm' })
    const { controller, deps } = harness(resolves, model)
    controller.queueModelCommand('openrouter m')
    await settle()
    expect(model.select.mock.calls).toEqual([[{ provider: 'openrouter', model: 'm' }]])
    expect(deps.appendNotice).toHaveBeenCalledWith('Model is already openrouter/m.')
  })
})

describe('host-default seed records nothing (dsh 0.3)', () => {
  const agentWith = (model: ReturnType<typeof fakeModel>) => ({ model, options: {} as { provider?: string, model?: string } })

  it('fills an unset route through the options and never selects', () => {
    const options: { provider?: string, model?: string } = {}
    const model = { current: () => options.provider && options.model ? { provider: options.provider, model: options.model } : undefined, select: vi.fn() }
    expect(seedHostDefault({ model, options } as never, { provider: 'openrouter', model: 'd' })).toBe(true)
    expect(options).toEqual({ provider: 'openrouter', model: 'd' })
    expect(model.current()).toEqual({ provider: 'openrouter', model: 'd' })
    expect(model.select).not.toHaveBeenCalled()
  })

  it('leaves a bound route alone and ignores a malformed default', () => {
    const bound = agentWith(fakeModel(undefined, { provider: 'openrouter', model: 'm' }))
    expect(seedHostDefault(bound as never, { provider: 'openrouter', model: 'd' })).toBe(false)
    expect(bound.options).toEqual({})
    const unset = agentWith(fakeModel(undefined))
    expect(seedHostDefault(unset as never, { provider: 'openrouter' })).toBe(false)
    expect(seedHostDefault(unset as never, undefined)).toBe(false)
    expect(unset.options).toEqual({})
  })
})

describe('session-reference previews need a route (dsh 0.3)', () => {
  it('gives the next step\'s provider and model, or nothing when no model is selected', () => {
    expect(nextStepRoute(fakeModel(undefined))).toBeUndefined()
    expect(nextStepRoute(fakeModel(undefined, { provider: 'openrouter', model: 'm', reasoningEffort: 'high' })))
      .toEqual({ provider: 'openrouter', model: 'm' })
    expect(NO_MODEL_NOTICE).toBe('No model selected; choose one with /model.')
  })
})
