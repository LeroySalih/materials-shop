// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const scriptsDir = join(import.meta.dirname, '..', 'scripts')

// Under `set -o pipefail`, `cmd | head` fails the whole pipeline with exit 141 (SIGPIPE) as soon
// as cmd writes more than head reads. A deploy failed that way once (39 new commits, a pipe into head).
test('no pipefail script pipes into head', () => {
  const dir = join(import.meta.dirname, '..', 'scripts')
  const offenders = readdirSync(dir)
    .filter((f) => f.endsWith('.sh'))
    .filter((f) => {
      const text = readFileSync(join(dir, f), 'utf8')
      return /pipefail/.test(text) && /\|\s*head\b/.test(text)
    })
  expect(offenders).toEqual([])
})

// Live follows main now (the dashboard deploys DEPLOY_BRANCH=main once Leroy approves). The live
// folder on dino.ksa was cloned on the old prod branch, so deploy.sh switches it to main itself,
// after the database backup and before the pull.
describe('scripts/deploy.sh follows the branch the dashboard deploys', () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

  // A made-up GitHub repo with main and prod, a live folder cloned on prod (the old flow) with
  // deploy.sh in it, and a pretend docker (no images yet, everything else works) and curl.
  function liveFolder() {
    const tmp = mkdtempSync(join(tmpdir(), 'deploy-'))
    const [origin, work, live, bin] = ['origin.git', 'work', 'live', 'bin'].map((n) => join(tmp, n)) as [string, string, string, string]
    git(tmp, 'init', '-q', '--bare', '-b', 'main', origin)
    git(tmp, 'clone', '-q', origin, work)
    git(work, 'config', 'user.name', 't')
    git(work, 'config', 'user.email', 't@example.invalid')
    mkdirSync(join(work, 'scripts'))
    copyFileSync(join(scriptsDir, 'deploy.sh'), join(work, 'scripts', 'deploy.sh'))
    writeFileSync(join(work, '.gitignore'), '.deploy.lock\nbackups/\n')
    git(work, 'add', '.')
    git(work, 'commit', '-q', '-m', 'first')
    git(work, 'push', '-q', 'origin', 'main', 'main:prod')
    git(tmp, 'clone', '-q', '-b', 'prod', origin, live)
    writeFileSync(join(work, 'new.txt'), 'merged after the switch\n')
    git(work, 'add', '.')
    git(work, 'commit', '-q', '-m', 'merged into main')
    git(work, 'push', '-q', 'origin', 'main')
    mkdirSync(bin)
    writeFileSync(join(bin, 'docker'), '#!/bin/sh\n[ "$1 $2" = "image inspect" ] && exit 1\nexit 0\n')
    writeFileSync(join(bin, 'curl'), '#!/bin/sh\necho 302\n')
    chmodSync(join(bin, 'docker'), 0o755)
    chmodSync(join(bin, 'curl'), 0o755)
    const deploy = (branch: string) =>
      spawnSync('bash', ['scripts/deploy.sh'], {
        cwd: live,
        encoding: 'utf8',
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, DEPLOY_BRANCH: branch, SKIP_PRUNE: '1' },
      })
    return { origin, live, deploy }
  }

  test('switches the live folder from prod to main, after the backup', () => {
    const { origin, live, deploy } = liveFolder()
    const r = deploy('main')
    const out = r.stdout + r.stderr
    expect(r.status, out).toBe(0)
    expect(git(live, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main')
    expect(git(live, 'rev-parse', 'HEAD')).toBe(git(origin, 'rev-parse', 'main'))
    expect(existsSync(join(live, 'new.txt'))).toBe(true)
    expect(out.indexOf('Backing up the database')).toBeGreaterThanOrEqual(0)
    expect(out.indexOf('Backing up the database')).toBeLessThan(out.indexOf("switching it to follow 'main'"))
  })

  test('refuses a branch that is not main or prod and changes nothing', () => {
    const { live, deploy } = liveFolder()
    const r = deploy('claude/x')
    expect(r.status).not.toBe(0)
    expect(r.stderr).toContain('only main')
    expect(git(live, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('prod')
  })
})
