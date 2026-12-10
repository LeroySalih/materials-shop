// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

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
