/**
 * Every service the main plugin reads off its Context must be reachable from that Context: cordis 4 throws
 * `cannot get property "<name>" without inject` for any other property read. dsh 0.3.0-rc.4 boot died this way
 * (the child list and /resume read `ctx.sessionProjections`, absent from `inject`), and mocked unit tests cannot see
 * it, so this scan pins the rule by construction: a bare `ctx.<name>` read in the main plugin's sources is either a
 * cordis built-in, a service this package provides itself, or declared in `inject`.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { inject } from '../src/index.ts'

const SRC = join(import.meta.dirname, '..', 'src')
/** `src/startup.ts` is a separate plugin with its own `inject`; `src/vendor` is third-party code. */
const OTHER_PLUGINS = new Set(['startup.ts'])
/** Context members cordis itself installs (the reflect mixins, the logger, the loader and the fiber). */
const BUILTINS = new Set([
  'get', 'set', 'on', 'off', 'once', 'emit', 'parallel', 'serial', 'waterfall', 'bail', 'events', 'provide',
  'effect', 'inject', 'plugin', 'reflect', 'fiber', 'scope', 'runtime', 'root', 'registry', 'logger', 'loader',
  'extend', 'isolate', 'accessor', 'mixin', 'alias',
])

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'vendor' ? [] : sources(path)
    return entry.name.endsWith('.ts') && !OTHER_PLUGINS.has(relative(SRC, path)) ? [path] : []
  })
}

/** Comments name services in prose (`a bare ctx.loader read would throw`); only code counts. */
const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

describe('the main plugin declares every Context service it reads', () => {
  const files = sources(SRC).map(path => ({ path: relative(SRC, path), text: code(readFileSync(path, 'utf8')) }))
  const provided = new Set(files.flatMap(({ text }) => [...text.matchAll(/super\(ctx, '([A-Za-z]\w*)'\)/g)].map(m => m[1]!)))

  it('finds the reads it guards', () => {
    expect(files.some(({ path }) => path === join('chat', 'subagents.ts'))).toBe(true)
    expect(provided).toEqual(new Set(['tui', 'tuiPrompt', 'dashboard']))
  })

  it('has no bare ctx.<service> read outside inject, the built-ins and its own services', () => {
    const declared = new Set<string>(inject)
    const undeclared = files.flatMap(({ path, text }) =>
      [...text.matchAll(/(?<![\w$.])(?:this\.)?ctx\.([A-Za-z_$][\w$]*)/g)]
        .map(m => m[1]!)
        .filter(name => !BUILTINS.has(name) && !provided.has(name) && !declared.has(name))
        .map(name => `${path}: ctx.${name}`))
    expect([...new Set(undeclared)]).toEqual([])
  })
})
