/**
 * Real boot, no mocks: the packed working tree installs into a scratch DSH_HOME through the launcher's own plugin
 * manager, then `dsh --profile tui` starts under a pty (util-linux `script`) and must reach its prompt and exit cleanly
 * on Ctrl+D. A second boot opens /resume over the first boot's session, which reads the projection cache. The mocked
 * unit suite cannot see a construction-order or undeclared-inject failure (dsh 0.3.0-rc.4 died at createTuiChat on
 * both); this does. Needs `DSH_BIN` (a dsh 0.3 launcher, e.g. Foundry's tools/orch/node_modules/.bin/dsh); no key, no
 * model call (read-only, model unset).
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const DSH_BIN = process.env.DSH_BIN
const REPO = join(import.meta.dirname, '..')
const BOOT_MS = 20_000

/** Visible text of a pty capture: escape sequences dropped (an OSC ends at BEL or ST). */
const visible = (raw: string): string =>
  raw.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?<>=]*[ -/]*[@-~]|\x1b[=>()][0-9A-Za-z]?/g, '')

interface Boot { readonly code: number | null; readonly text: string }

/** Start the TUI under a pty, send `keys` once `ready` shows, then Ctrl+D (twice, for an open overlay). */
function boot(home: string, ready: RegExp, keys: readonly string[] = []): Promise<Boot> {
  const command = `stty cols 120 rows 40; exec ${JSON.stringify(DSH_BIN)} --profile tui`
  const child = spawn('script', ['-q', '-e', '-c', command, '/dev/null'], {
    env: { PATH: process.env.PATH, HOME: home, TERM: 'xterm-256color', DSH_HOME: home, DSH_PERMISSION_MODE: 'read-only' },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let raw = ''
  return new Promise((resolve, reject) => {
    let sent = false
    const kill = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`no exit within ${BOOT_MS} ms:\n${visible(raw)}`)) }, BOOT_MS)
    const onData = (chunk: Buffer): void => {
      raw += chunk.toString('utf8')
      if (sent || !ready.test(visible(raw))) return
      sent = true
      const steps = [...keys, '\x1b', '\x04', '\x04']
      steps.forEach((key, index) => setTimeout(() => child.stdin.write(key), 1_500 * (index + 1)))
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('exit', code => { clearTimeout(kill); resolve({ code, text: visible(raw) }) })
  })
}

describe.skipIf(DSH_BIN === undefined)('dsh --profile tui boots the packed fork (DSH_BIN)', () => {
  let home = ''
  beforeAll(() => {
    home = mkdtempSync(join(tmpdir(), 'dsh-tui-boot-'))
    const pack = spawnSync('npm', ['pack', '--ignore-scripts', '--silent', '--pack-destination', home], { cwd: REPO, encoding: 'utf8' })
    expect(pack.status, pack.stderr).toBe(0)
    const tarball = join(home, pack.stdout.trim().split('\n').at(-1)!)
    const add = spawnSync(DSH_BIN!, ['plugin', '--profile', 'tui', 'add', '--ignore-scripts', `file:${tarball}`], {
      env: { ...process.env, DSH_HOME: home }, encoding: 'utf8',
    })
    expect(add.status, add.stdout + add.stderr).toBe(0)
  }, 120_000)
  afterAll(() => { if (home !== '') rmSync(home, { recursive: true, force: true }) })

  it('reaches the prompt with the child list and exits 0 on Ctrl+D', async () => {
    const { code, text } = await boot(home, /permission read-only/)
    expect(text.match(/fatal load failure|without inject|Child agent list is unavailable/)?.[0]).toBeUndefined()
    expect(text).toMatch(/Runtime Dashboard/)
    expect(code).toBe(0)
  }, BOOT_MS + 5_000)

  it('opens /resume over the earlier session without a scan failure', async () => {
    const { code, text } = await boot(home, /permission read-only/, ['/resume', '\r'])
    expect(text.match(/fatal load failure|without inject|Resume session scan failed[^\n]*|Resume is not available/)?.[0]).toBeUndefined()
    expect(code).toBe(0)
  }, BOOT_MS + 5_000)
})
