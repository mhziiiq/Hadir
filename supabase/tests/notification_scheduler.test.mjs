import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const workflow = readFileSync(new URL('../../.github/workflows/hadir-disposable-notifications.yml', import.meta.url), 'utf8')
const inline = workflow.match(/node --input-type=module <<'JS'\r?\n([\s\S]*?)\r?\n\s+JS\s*$/)?.[1]
assert.ok(inline, 'inline workflow caller found')
const url = 'https://yqljstuvhnzamgflnytr.supabase.co/functions/v1/send-attendance-notifications'
const fixtureEnv = {
  HADIR_DISPOSABLE_WORKER_KEY: 'f'.repeat(43),
  HADIR_DISPOSABLE_SUPABASE_API_KEY: 'fictional-disposable-api-key',
}

async function run(replies, env = fixtureEnv) {
  const calls = []
  const logs = []
  const errors = []
  const process = { env }
  await runInNewContext(`(async () => {\n${inline}\n})()`, {
    process,
    console: { log: message => logs.push(message), error: message => errors.push(message) },
    AbortSignal,
    fetch: async (destination, options) => {
      calls.push({ destination, options })
      const reply = replies[calls.length - 1]
      if (!reply) throw new Error('unexpected call')
      if (reply instanceof Error) throw reply
      return { status: reply.status, json: async () => reply.body }
    },
  })
  return { calls, logs, errors, code: process.exitCode }
}

const ok = claimed => ({ status: 200, body: { claimed, finalized: claimed } })

test('schedules are disabled unless explicitly enabled on the repository default branch', () => {
  assert.match(workflow, /cron: '2-57\/5 \* \* \* \*'/)
  assert.match(workflow, /github\.repository == 'mhziiiq\/Hadir'/)
  assert.match(workflow, /github\.ref_name == github\.event\.repository\.default_branch/)
  assert.match(workflow, /vars\.HADIR_DISPOSABLE_SCHEDULER_ENABLED == 'true'/)
  assert.match(workflow, /permissions: \{\}/)
  assert.match(workflow, /cancel-in-progress: false/)
  assert.match(workflow, /environment: hadir-disposable-notifications/)
  assert.doesNotMatch(workflow, /^\s+(?:push|pull_request|pull_request_target):/m)
  assert.doesNotMatch(workflow, /service.role|VAPID_PRIVATE_KEY/i)
})

test('missing or malformed secrets stop before any network request', async () => {
  for (const env of [{}, { ...fixtureEnv, HADIR_DISPOSABLE_WORKER_KEY: 'short' },
    { ...fixtureEnv, HADIR_DISPOSABLE_SUPABASE_API_KEY: 'bad\r\nheader' }]) {
    const result = await run([], env)
    assert.equal(result.code, 1)
    assert.equal(result.calls.length, 0)
    assert.deepEqual(result.errors, ['Missing or malformed disposable scheduler secrets'])
  }
})

test('one empty batch stops with the fixed target and redirects disabled', async () => {
  const result = await run([ok(0)])
  assert.equal(result.code, undefined)
  assert.equal(result.calls.length, 1)
  const [{ destination, options }] = result.calls
  assert.equal(destination, url)
  assert.equal(options.method, 'POST')
  assert.equal(options.redirect, 'error')
  assert.equal(options.body, '{}')
  assert.equal(options.headers.apikey, fixtureEnv.HADIR_DISPOSABLE_SUPABASE_API_KEY)
  assert.equal(options.headers['x-hadir-worker-key'], fixtureEnv.HADIR_DISPOSABLE_WORKER_KEY)
  assert.ok(options.signal instanceof AbortSignal)
  assert.deepEqual(result.logs, ['Disposable worker poll completed: 0 finalized'])
})

test('backlog drains serially and stops once the batch is partial', async () => {
  const result = await run([ok(12), ok(12), ok(2)])
  assert.equal(result.calls.length, 3)
  assert.deepEqual(result.logs, ['Disposable worker poll completed: 26 finalized'])
  assert.equal(result.code, undefined)
})

test('a saturated backlog caps the invocation at four batches', async () => {
  const result = await run([ok(12), ok(12), ok(12), ok(12), ok(12)])
  assert.equal(result.calls.length, 4)
  assert.deepEqual(result.logs, ['Disposable worker poll completed: 48 finalized'])
})

test('HTTP rejection fails without printing a response body or retrying', async () => {
  const result = await run([{ status: 503, body: { error: 'private details' } }, ok(0)])
  assert.equal(result.code, 1)
  assert.equal(result.calls.length, 1)
  assert.deepEqual(result.errors, ['Worker returned HTTP 503'])
})

test('network failures are sanitized and left for the next tick', async () => {
  const result = await run([new Error(fixtureEnv.HADIR_DISPOSABLE_WORKER_KEY), ok(0)])
  assert.equal(result.code, 1)
  assert.equal(result.calls.length, 1)
  assert.deepEqual(result.errors, ['Worker request failed or timed out'])
})

test('partial finalization and unexpected counts fail closed', async () => {
  for (const body of [null, { claimed: 3, finalized: 2 }, { claimed: 13, finalized: 13 },
    { claimed: '0', finalized: '0' }]) {
    const result = await run([{ status: 200, body }])
    assert.equal(result.code, 1)
    assert.equal(result.calls.length, 1)
    assert.deepEqual(result.errors, ['Worker returned invalid or incomplete batch counts'])
  }
})
