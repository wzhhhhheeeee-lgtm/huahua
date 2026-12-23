import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { describe, it } from 'node:test'
import { createAiRedrawMiddleware } from '../backend/aiRedrawProxy.ts'
import { createDesktopMode } from '../backend/desktopMode.ts'
import { SECURITY_HEADERS, createGameRequestHandler } from '../backend/serveGame.ts'

async function callAi(
  middleware: ReturnType<typeof createAiRedrawMiddleware>,
  reqPath: string,
  payload?: unknown,
  extraHeaders: Record<string, string> = {},
) {
  const req = Readable.from(payload === undefined ? [] : [Buffer.from(JSON.stringify(payload))]) as Readable & IncomingMessage
  req.method = payload === undefined ? 'GET' : 'POST'
  req.url = reqPath
  req.headers = { 'content-type': 'application/json', ...extraHeaders }
  const headers = new Headers()
  let body = Buffer.alloc(0)
  const res = {
    statusCode: 200,
    setHeader(name: string, value: string) { headers.set(name, value) },
    end(value: string | Uint8Array) { body = Buffer.from(value) },
  }
  await middleware(req, res as unknown as ServerResponse, () => { res.statusCode = 404 })
  return { status: res.statusCode, headers, body }
}

describe('HTTP server security, health, and unified errors', () => {
  it('sets security headers, returns /health, logs /api requests, and blocks traversal with unified JSON error', async () => {
    const logs: Record<string, unknown>[] = []
    const { handler, dispose } = createGameRequestHandler({
      redraw: createAiRedrawMiddleware({}),
      desktop: createDesktopMode(),
      log: (entry) => logs.push(entry),
    })
    const server = createServer(handler)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
    const addr = server.address() as { port: number }
    const base = `http://127.0.0.1:${addr.port}`

    try {
      const health = await fetch(`${base}/health`)
      assert.equal(health.status, 200)
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
        assert.equal(health.headers.get(k), v)
      }
      assert.match(health.headers.get('content-security-policy') ?? '', /default-src 'self'/)
      assert.ok(health.headers.get('x-request-id'))
      const healthBody = await health.json() as { ok: boolean; service: string }
      assert.equal(healthBody.ok, true)
      assert.equal(healthBody.service, 'break-the-window-web')

      const unknownApi = await fetch(`${base}/api/does-not-exist`)
      assert.equal(unknownApi.status, 404)
      const unknownJson = await unknownApi.json() as { error: { code: string; message: string } }
      assert.equal(unknownJson.error.code, 'NOT_FOUND')
      assert.equal(logs.length, 1)
      assert.equal(logs[0]!.path, '/api/does-not-exist')

      const traversal = await fetch(`${base}/..%2fpackage.json`)
      assert.equal(traversal.status, 404)

      const desktopForbidden = await fetch(`${base}/api/desktop-mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
        body: JSON.stringify({ action: 'start' }),
      })
      assert.equal(desktopForbidden.status, 403)
      const desktopJson = await desktopForbidden.json() as { error: { code: string; message: string } }
      assert.equal(desktopJson.error.code, 'FORBIDDEN')
    } finally {
      dispose()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('enforces optional AI_REDRAW_ACCESS_TOKEN on redraw and redeem endpoints', async () => {
    const middleware = createAiRedrawMiddleware({
      GRSAI_API_KEY: 'server-only-key',
      AI_REDRAW_ACCESS_TOKEN: 'secret-token-123',
      AI_REDRAW_REDEEM_CODES: 'VIP100:100',
    })

    const envRes = await callAi(middleware, '/api/pixel-redraw/env')
    assert.deepEqual(JSON.parse(envRes.body.toString()), { available: true, requiresToken: true })

    const denied = await callAi(middleware, '/api/pixel-redraw/billing/redeem', { code: 'VIP100' })
    assert.equal(denied.status, 401)
    assert.equal(JSON.parse(denied.body.toString()).error.code, 'UNAUTHORIZED')

    const allowed = await callAi(
      middleware,
      '/api/pixel-redraw/billing/redeem',
      { code: 'VIP100' },
      { authorization: 'Bearer secret-token-123' },
    )
    assert.equal(allowed.status, 200)
    assert.equal(JSON.parse(allowed.body.toString()).balanceCents, 100)
  })
})
