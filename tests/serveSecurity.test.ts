import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { describe, it } from 'node:test'
import { createAiRedrawMiddleware } from '../backend/aiRedrawProxy.ts'
import { SECURITY_HEADERS, createGameRequestHandler, serveStaticAsset } from '../backend/serveGame.ts'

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
    assert.deepEqual(JSON.parse(envRes.body.toString()), { available: true, requiresToken: true, requiresAuth: false })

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

  it('blocks unauthenticated AI redraw and redeem calls when bound to session auth', async () => {
    let signedIn = false
    const middleware = createAiRedrawMiddleware(
      { GRSAI_API_KEY: 'server-only-key', AI_REDRAW_REDEEM_CODES: 'AUTH50:50' },
      fetch,
      { isAuthenticated: () => signedIn },
    )

    const envRes = await callAi(middleware, '/api/pixel-redraw/env')
    assert.deepEqual(JSON.parse(envRes.body.toString()), { available: true, requiresToken: false, requiresAuth: true })

    const deniedRedraw = await callAi(middleware, '/api/pixel-redraw', { referenceImage: 'iVBORw0KGgo=' })
    assert.equal(deniedRedraw.status, 401)
    assert.equal(JSON.parse(deniedRedraw.body.toString()).error.code, 'UNAUTHORIZED')

    const deniedRedeem = await callAi(middleware, '/api/pixel-redraw/billing/redeem', { code: 'AUTH50' })
    assert.equal(deniedRedeem.status, 401)
    assert.equal(JSON.parse(deniedRedeem.body.toString()).error.code, 'UNAUTHORIZED')

    signedIn = true
    const allowedRedeem = await callAi(middleware, '/api/pixel-redraw/billing/redeem', { code: 'AUTH50' })
    assert.equal(allowedRedeem.status, 200)
    assert.equal(JSON.parse(allowedRedeem.body.toString()).balanceCents, 50)
  })

  it('serves the start-screen MP4 demo with a video MIME type and byte ranges', async () => {
    const distDir = await mkdtemp(join(tmpdir(), 'btw-video-'))
    const payload = Buffer.from('00000018ftypmp42')
    await writeFile(join(distDir, 'cover-gameplay-demo.mp4'), payload)
    const server = createServer((req, res) => { void serveStaticAsset(req, res, distDir) })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
    const addr = server.address() as { port: number }
    const url = `http://127.0.0.1:${addr.port}/cover-gameplay-demo.mp4`

    try {
      const response = await fetch(url)
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('content-type'), 'video/mp4')
      assert.equal(response.headers.get('accept-ranges'), 'bytes')
      assert.equal(response.headers.get('content-length'), String(payload.length))
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), payload)

      const partial = await fetch(url, { headers: { Range: 'bytes=2-5' } })
      assert.equal(partial.status, 206)
      assert.equal(partial.headers.get('content-range'), `bytes 2-5/${payload.length}`)
      assert.equal(partial.headers.get('content-length'), '4')
      assert.deepEqual(Buffer.from(await partial.arrayBuffer()), payload.subarray(2, 6))

      const suffix = await fetch(url, { headers: { Range: 'bytes=-3' } })
      assert.equal(suffix.status, 206)
      assert.equal(suffix.headers.get('content-range'), `bytes ${payload.length - 3}-${payload.length - 1}/${payload.length}`)
      assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), payload.subarray(-3))

      const unsatisfied = await fetch(url, { headers: { Range: 'bytes=99-100' } })
      assert.equal(unsatisfied.status, 416)
      assert.equal(unsatisfied.headers.get('content-range'), `bytes */${payload.length}`)
    } finally {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await rm(distDir, { recursive: true, force: true })
    }
  })
})
