import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { request } from 'node:http'
import { createChatLimits } from '../server/limits.js'

const port = 5471
const base = `http://127.0.0.1:${port}`

test('the server says when AI is off and turns bad requests away', async (t) => {
  const child = spawn(process.execPath, ['server/app.js'], {
    env: { ...process.env, PORT: port, HOST: '127.0.0.1', OPENAI_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => child.kill())
  await new Promise((done, fail) => {
    child.stdout.once('data', done)
    child.once('exit', () => fail(Error('The server did not start')))
  })
  const post = (body, headers) =>
    fetch(base + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body,
    }).then((r) => r.status)

  const state = await fetch(base + '/api/chat')
  assert.deepEqual(await state.json(), { ready: false })
  assert.equal(state.headers.get('cache-control'), 'no-store')
  assert.equal(await post('{"message":"hi"}'), 503)
  assert.equal(await post('{'), 400)
  assert.equal(await post('{}', { 'Content-Type': 'text/plain' }), 403)
  assert.equal(await post('{}', { Origin: 'https://elsewhere.example' }), 403)
  assert.equal(await post('x'.repeat(70000)), 413)
  // fetch tidies the path, so ask for the climb as written.
  const climb = await new Promise((done) =>
    request({ port, host: '127.0.0.1', path: '/..%2fpackage.json' }, (r) => {
      r.resume()
      done(r.statusCode)
    }).end(),
  )
  assert.equal(climb, 404)
  assert.equal((await fetch(base + '/.env')).status, 404)
})

test('the shared key has a limit per minute, per day and at once', () => {
  const reserve = createChatLimits({ perMinute: 2, perDay: 3, concurrent: 1 })
  const first = reserve(0)
  assert.equal(reserve(1).retry, 5)
  first.release()
  reserve(2).release()
  assert.match(reserve(3).error, /busy/)
  reserve(70000).release()
  assert.match(reserve(200000).error, /daily limit/)
  assert.ok(reserve(86400001 + 200000).release)
})
