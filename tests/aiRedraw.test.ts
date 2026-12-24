import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { describe, it } from 'node:test'
import { createAiRedrawMiddleware } from '../backend/aiRedrawProxy'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ZkAAAAASUVORK5CYII=', 'base64')
const referenceImage = png.toString('base64')
const redraw = { referenceImage, extraPrompt: '戴蓝色蝴蝶结' }

async function request(
  middleware: ReturnType<typeof createAiRedrawMiddleware>,
  reqPath: string,
  payload?: unknown,
  contentType = 'application/json',
  extraHeaders: Record<string, string> = {},
) {
  const req = Readable.from(payload === undefined ? [] : [Buffer.from(JSON.stringify(payload))]) as Readable & IncomingMessage
  req.method = payload === undefined ? 'GET' : 'POST'
  req.url = reqPath
  req.headers = { 'content-type': contentType, ...extraHeaders }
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

describe('Shared AI redraw', () => {
  it('uses the server credentials and returns the resulting image', async () => {
    const calls: string[] = []
    const endpoint = 'https://grsaiapi.com/v1/api/generate'
    const resultEndpoint = 'https://grsaiapi.com/v1/api/result?id=test-job'
    const imageUrl = 'https://file8.aitohumanize.com/file/out.png'
    const middleware = createAiRedrawMiddleware({
      GRSAI_API_KEY: 'server-only-key',
      GRSAI_BASE_URL: 'https://grsaiapi.com',
    }, async (input, init) => {
      const url = String(input)
      calls.push(url)
      if (url === endpoint) {
        assert.equal(init?.method, 'POST')
        assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer server-only-key')
        const payload = JSON.parse(String(init?.body))
        assert.equal(payload.model, 'nano-banana-2.1')
        assert.equal(payload.replyType, 'async')
        assert.deepEqual(payload.images, [`data:image/png;base64,${referenceImage}`])
        assert.match(payload.prompt, /full-body chibi.*#FFFFFF.*smooth.*戴蓝色蝴蝶结/)
        return Response.json({ id: 'test-job', status: 'running' })
      }
      if (url === resultEndpoint) {
        assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer server-only-key')
        return Response.json({ status: 'succeeded', results: [{ url: imageUrl }] })
      }
      assert.equal(url, imageUrl)
      assert.equal(new Headers(init?.headers).get('Authorization'), null)
      return new Response(png, { headers: { 'Content-Type': 'image/png' } })
    })

    const state = await request(middleware, '/api/pixel-redraw/env')
    assert.deepEqual(JSON.parse(state.body.toString()), { available: true, requiresToken: false, requiresAuth: false })
    const result = await request(middleware, '/api/pixel-redraw', redraw)
    assert.equal(result.status, 200)
    assert.equal(result.headers.get('Content-Type'), 'image/png')
    assert.deepEqual(result.body, png)
    assert.deepEqual(calls, [endpoint, resultEndpoint, imageUrl])
  })

  it('shares an in-flight job and resumes the same provider task after query failures', async () => {
    let generations = 0
    let queries = 0
    const middleware = createAiRedrawMiddleware({ GRSAI_API_KEY: 'test-key' }, async input => {
      const url = new URL(String(input))
      if (url.pathname === '/v1/api/generate') {
        generations++
        return Response.json({ id: 'same-job', status: 'running' })
      }
      if (url.pathname === '/v1/api/result') {
        assert.equal(url.searchParams.get('id'), 'same-job')
        queries++
        if (queries <= 3) return new Response('<html>Bad gateway</html>')
        return Response.json({ status: 'succeeded', results: [{ url: 'https://file8.aitohumanize.com/out.png' }] })
      }
      return new Response(png)
    })
    const [first, second] = await Promise.all([
      request(middleware, '/api/pixel-redraw', redraw), request(middleware, '/api/pixel-redraw', redraw),
    ])
    assert.match(first.body.toString(), /继续查询/)
    assert.deepEqual(second.body, first.body)
    assert.equal(queries, 3)
    const retried = await request(middleware, '/api/pixel-redraw', redraw)
    assert.deepEqual(retried.body, png)
    assert.equal(generations, 1)
    assert.equal(queries, 4)
  })

  it('retries a failed download without regenerating and follows CDN redirects', async () => {
    let generations = 0
    let downloads = 0
    const middleware = createAiRedrawMiddleware({ GRSAI_API_KEY: 'test-key' }, async (input) => {
      const url = new URL(String(input))
      if (url.pathname === '/v1/api/generate') {
        generations++
        return Response.json({ status: 'succeeded', results: [{ url: 'https://file2.aitohumanize.com/source' }] })
      }
      if (url.pathname === '/source') return Response.redirect('https://file3.aitohumanize.com/result')
      downloads++
      return downloads === 1 ? new Response(null, { status: 503 }) :
        new Response(png, { headers: { 'Content-Type': 'application/octet-stream' } })
    })
    assert.match((await request(middleware, '/api/pixel-redraw', redraw)).body.toString(), /HTTP 503/)
    const result = await request(middleware, '/api/pixel-redraw', redraw)
    assert.equal(result.headers.get('Content-Type'), 'image/png')
    assert.deepEqual(result.body, png)
    assert.equal(generations, 1)
  })
  it('reports that the service is unavailable until the owner provides a key', async () => {
    const middleware = createAiRedrawMiddleware({})
    const state = await request(middleware, '/api/pixel-redraw/env')
    assert.deepEqual(JSON.parse(state.body.toString()), { available: false, requiresToken: false, requiresAuth: false })
    assert.equal((await request(middleware, '/api/pixel-redraw', redraw)).status, 503)
  })

  it('reports a download error for an unapproved image host without contacting it', async () => {
    const calls: string[] = []
    const middleware = createAiRedrawMiddleware({ GRSAI_API_KEY: 'server-only-key' }, async (input) => {
      calls.push(String(input))
      return Response.json({
        status: 'succeeded',
        results: [{ url: 'https://file8.aitohumanize.com.example.test/out.png' }],
      })
    })
    const result = await request(middleware, '/api/pixel-redraw', redraw)
    assert.equal(result.status, 502)
    assert.match(result.body.toString(), /已生成图片.*未能下载/)
    assert.deepEqual(calls, ['https://grsai.dakka.com.cn/v1/api/generate'])
  })

  it('validates requests and keeps provider authentication details on the server', async () => {
    let calls = 0
    const middleware = createAiRedrawMiddleware({ GRSAI_API_KEY: 'server-only-key' }, async () => {
      calls++
      return Response.json({ error: 'server-only-key' }, { status: 401 })
    })
    assert.equal((await request(middleware, '/api/pixel-redraw', { cols: 1 })).status, 400)
    assert.equal((await request(middleware, '/api/pixel-redraw', redraw, 'text/plain')).status, 415)
    const result = await request(middleware, '/api/pixel-redraw', redraw)
    assert.equal(calls, 1)
    assert.equal(result.status, 502)
    assert.match(result.body.toString(), /密钥验证失败/)
    assert.doesNotMatch(result.body.toString(), /server-only-key/)
  })

  it('meters ¥0.50 per successful AI generation, enforces balance when enabled, and supports one-time redeem codes', async () => {
    let downloads = 0
    const middleware = createAiRedrawMiddleware({
      GRSAI_API_KEY: 'server-only-key',
      AI_REDRAW_REQUIRE_BALANCE: '1',
      AI_REDRAW_INITIAL_BALANCE_CENTS: '0',
      AI_REDRAW_REDEEM_CODES: 'TEST100:100',
    }, async (input) => {
      const url = new URL(String(input))
      if (url.pathname === '/v1/api/generate') {
        return Response.json({ status: 'succeeded', results: [{ url: 'https://file8.aitohumanize.com/out.png' }] })
      }
      downloads++
      return downloads === 1 ? new Response(null, { status: 503 }) : new Response(png)
    })

    const initial = JSON.parse((await request(middleware, '/api/pixel-redraw/billing')).body.toString())
    assert.equal(initial.priceCents, 50)
    assert.equal(initial.priceLabel, '¥0.50/次')
    assert.equal(initial.balanceCents, 0)
    assert.equal(initial.canRedeem, true)

    assert.equal((await request(middleware, '/api/pixel-redraw', redraw)).status, 402)

    const redeemOk = await request(middleware, '/api/pixel-redraw/billing/redeem', { code: 'test100' })
    assert.equal(redeemOk.status, 200)
    assert.equal(JSON.parse(redeemOk.body.toString()).balanceCents, 100)
    assert.equal((await request(middleware, '/api/pixel-redraw/billing/redeem', { code: 'TEST100' })).status, 409)

    const failed = await request(middleware, '/api/pixel-redraw', redraw)
    assert.equal(failed.status, 502)
    assert.equal(JSON.parse((await request(middleware, '/api/pixel-redraw/billing')).body.toString()).balanceCents, 100)

    const ok = await request(middleware, '/api/pixel-redraw', redraw)
    assert.equal(ok.status, 200)
    assert.equal(ok.headers.get('X-Redraw-Price-Cents'), '50')
    const after = JSON.parse((await request(middleware, '/api/pixel-redraw/billing')).body.toString())
    assert.equal(after.balanceCents, 50)
    assert.equal(after.generationCount, 1)
    assert.equal(after.totalChargedCents, 50)
    assert.equal(after.history.length, 1)
  })

  it('prevents concurrent balance overdraw, blocks cross-origin requests, rate-limits redeem, and persists ledger atomically', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'btw-ledger-'))
    const ledgerFile = path.join(dir, 'billing.json')
    try {
      let releaseFirst!: () => void
      const firstStarted = new Promise<void>((resolve) => {
        releaseFirst = resolve
      })
      const middleware = createAiRedrawMiddleware({
        GRSAI_API_KEY: 'server-only-key',
        AI_REDRAW_REQUIRE_BALANCE: '1',
        AI_REDRAW_INITIAL_BALANCE_CENTS: '50',
        AI_REDRAW_REDEEM_CODES: 'ONCE50:50',
        AI_REDRAW_REDEEM_MAX_PER_MINUTE: '2',
        AI_REDRAW_LEDGER_FILE: ledgerFile,
      }, async (input) => {
        const url = new URL(String(input))
        if (url.pathname === '/v1/api/generate') {
          await firstStarted
          return Response.json({ status: 'succeeded', results: [{ url: 'https://file8.aitohumanize.com/out.png' }] })
        }
        return new Response(png)
      })

      // Cross-origin request is rejected with structured code.
      const cross = await request(middleware, '/api/pixel-redraw/env', undefined, 'application/json', {
        host: '127.0.0.1:4173',
        origin: 'https://evil.example',
      })
      assert.equal(cross.status, 403)
      assert.equal(JSON.parse(cross.body.toString()).error.code, 'ORIGIN_FORBIDDEN')

      // Two distinct concurrent requests with only 1x balance: second gets 402 immediately.
      const req1 = request(middleware, '/api/pixel-redraw', { referenceImage, extraPrompt: '方案A' })
      await new Promise((r) => setTimeout(r, 10))
      const req2 = await request(middleware, '/api/pixel-redraw', { referenceImage, extraPrompt: '方案B' })
      assert.equal(req2.status, 402)
      assert.equal(JSON.parse(req2.body.toString()).error.code, 'INSUFFICIENT_BALANCE')
      releaseFirst()
      const res1 = await req1
      assert.equal(res1.status, 200)

      // Ledger written atomically without leaking reservedCents.
      const saved = JSON.parse(readFileSync(ledgerFile, 'utf8'))
      assert.equal(saved.balanceCents, 0)
      assert.equal(saved.generationCount, 1)
      assert.equal(saved.reservedCents, undefined)

      // Redeem endpoint enforces per-client rate limit.
      assert.equal((await request(middleware, '/api/pixel-redraw/billing/redeem', { code: 'BAD1' })).status, 400)
      assert.equal((await request(middleware, '/api/pixel-redraw/billing/redeem', { code: 'BAD2' })).status, 400)
      const limited = await request(middleware, '/api/pixel-redraw/billing/redeem', { code: 'ONCE50' })
      assert.equal(limited.status, 429)
      assert.equal(JSON.parse(limited.body.toString()).error.code, 'RATE_LIMITED')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
