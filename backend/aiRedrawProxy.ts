import { createHash, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export interface AiRedrawEnv {
  GRSAI_API_KEY?: string
  GRSAI_BASE_URL?: string
  GRSAI_MODEL?: string
  GRSAI_IMAGE_HOSTS?: string
  AI_REDRAW_PRICE_CENTS?: string
  AI_REDRAW_INITIAL_BALANCE_CENTS?: string
  AI_REDRAW_REQUIRE_BALANCE?: string
  AI_REDRAW_REDEEM_CODES?: string
  AI_REDRAW_LEDGER_FILE?: string
  AI_REDRAW_PAYMENT_QR_URL?: string
  AI_REDRAW_ALLOWED_ORIGINS?: string
  AI_REDRAW_MAX_PER_MINUTE?: string
  AI_REDRAW_REDEEM_MAX_PER_MINUTE?: string
  AI_REDRAW_TRUST_PROXY?: string
  AI_REDRAW_ACCESS_TOKEN?: string
  [key: string]: string | undefined
}

export interface BillingLedgerEntry {
  id: string
  timestamp: number
  priceCents: number
  label: string
}

interface BillingState {
  balanceCents: number
  reservedCents: number
  totalChargedCents: number
  generationCount: number
  redeemedCodes: string[]
  history: BillingLedgerEntry[]
}

const DEFAULT_PRICE_CENTS = 50
const DEFAULT_MAX_REDRAW_PER_MINUTE = 10
const DEFAULT_MAX_REDEEM_PER_MINUTE = 10
const RATE_WINDOW_MS = 60_000

interface RedrawRequest {
  referenceImage: string
  extraPrompt?: string
}

const MAX_REQUEST_BYTES = 2 * 1024 * 1024
const MAX_IMAGE_BYTES = 16 * 1024 * 1024
const API_TIMEOUT_MS = 30_000
const POLL_TIMEOUT_MS = 180_000
const POLL_INTERVAL_MS = 2_500
const TASK_RETENTION_MS = 15 * 60_000
const MAX_PENDING_TASKS = 128
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

interface ProviderResult {
  id?: string
  status?: string
  results?: { url?: string }[]
}

interface RedrawTask {
  providerId?: string
  imageUrl?: string
  charged?: boolean
  reservedCents: number
  expires: number
  work?: Promise<{ bytes: Buffer; mime: string }>
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : fallback
}

function isOriginAllowed(req: IncomingMessage, allowedOrigins: Set<string>): boolean {
  const origin = req.headers?.origin
  if (!origin) return true
  if (typeof origin !== 'string') return false
  if (allowedOrigins.size > 0) return allowedOrigins.has(origin)
  const host = req.headers?.host
  if (typeof host !== 'string' || !host) return false
  return origin === `http://${host}` || origin === `https://${host}`
}

function getClientKey(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = req.headers?.['x-forwarded-for']
    const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim()
    if (first) return first
  }
  return req.socket?.remoteAddress || 'local'
}

function createRateLimiter(maxPerWindow: number, windowMs = RATE_WINDOW_MS) {
  const buckets = new Map<string, number[]>()
  return (key: string, now = Date.now()): { allowed: boolean; retryAfterSec: number } => {
    const cutoff = now - windowMs
    const recent = (buckets.get(key) ?? []).filter((t) => t > cutoff)
    if (recent.length >= maxPerWindow) {
      const oldest = recent[0] ?? now
      buckets.set(key, recent)
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)) }
    }
    recent.push(now)
    buckets.set(key, recent)
    if (buckets.size > 1024) {
      for (const [k, list] of buckets) {
        if (!list.some((t) => t > cutoff)) buckets.delete(k)
      }
    }
    return { allowed: true, retryAfterSec: 0 }
  }
}

function formatCny(cents: number): string {
  return `¥${(cents / 100).toFixed(2)}`
}

function parseRedeemCodes(raw: string | undefined): Map<string, number> {
  const map = new Map<string, number>()
  if (!raw) return map
  for (const part of raw.split(',')) {
    const [code, amount] = part.split(':').map((s) => s.trim())
    const cents = Number(amount)
    if (code && Number.isInteger(cents) && cents > 0) map.set(code.toUpperCase(), cents)
  }
  return map
}

function loadBillingState(ledgerFile: string | undefined, initialBalanceCents: number): BillingState {
  const fallback: BillingState = {
    balanceCents: initialBalanceCents,
    reservedCents: 0,
    totalChargedCents: 0,
    generationCount: 0,
    redeemedCodes: [],
    history: [],
  }
  if (!ledgerFile) return fallback
  try {
    const parsed = JSON.parse(readFileSync(ledgerFile, 'utf8')) as Partial<BillingState>
    if (!parsed || typeof parsed !== 'object') return fallback
    return {
      balanceCents: Number.isFinite(parsed.balanceCents) ? Math.max(0, Math.round(parsed.balanceCents!)) : initialBalanceCents,
      reservedCents: 0,
      totalChargedCents: Number.isFinite(parsed.totalChargedCents) ? Math.max(0, Math.round(parsed.totalChargedCents!)) : 0,
      generationCount: Number.isFinite(parsed.generationCount) ? Math.max(0, Math.round(parsed.generationCount!)) : 0,
      redeemedCodes: Array.isArray(parsed.redeemedCodes) ? parsed.redeemedCodes.filter((c): c is string => typeof c === 'string') : [],
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 20) : [],
    }
  } catch {
    return fallback
  }
}

function persistBillingState(ledgerFile: string | undefined, state: BillingState): void {
  if (!ledgerFile) return
  const tmpFile = `${ledgerFile}.${process.pid}.${Date.now()}.tmp`
  try {
    mkdirSync(dirname(ledgerFile), { recursive: true })
    const persisted = {
      balanceCents: state.balanceCents,
      totalChargedCents: state.totalChargedCents,
      generationCount: state.generationCount,
      redeemedCodes: state.redeemedCodes,
      history: state.history,
    }
    writeFileSync(tmpFile, JSON.stringify(persisted, null, 2), { encoding: 'utf8', mode: 0o600 })
    renameSync(tmpFile, ledgerFile)
  } catch (error) {
    try {
      unlinkSync(tmpFile)
    } catch {
      // Temp file may not exist.
    }
    console.warn('Failed to persist AI billing ledger:', error instanceof Error ? error.message : 'unknown error')
  }
}

async function readJsonBody(req: IncomingMessage, maxBytes = 4096): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    const bytes: Buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += bytes.length
    if (size > maxBytes) {
      req.resume()
      return null
    }
    chunks.push(bytes)
  }
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null
}

function buildRedrawPrompt({ extraPrompt }: RedrawRequest): string {
  return [
    'Redesign the subject as a single full-body chibi character illustration, two heads tall, with expressive eyes, complete hands and feet.',
    'Use a standing idle pose, facing forward or slightly sideways with generous margins.',
    'Use a pure white #FFFFFF background, no props or shadows, smooth anti-aliased ink contours, delicate cel shading and soft highlights.',
    'Preserve the hairstyle, hair color, accessories, eye color, expression, and outfit.',
    extraPrompt?.trim() ? `Additional request: ${extraPrompt.trim()}` : '',
  ].filter(Boolean).join(' ')
}

function safeStringEqual(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(provided, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

function lookupRedeemCode(map: Map<string, number>, code: string): { code: string; amount: number } | undefined {
  let matched: { code: string; amount: number } | undefined
  for (const [key, amount] of map.entries()) {
    if (safeStringEqual(key, code)) matched = { code: key, amount }
  }
  return matched
}

function hasValidAccessToken(req: IncomingMessage, requiredToken: string | undefined): boolean {
  if (!requiredToken) return true
  const authHeader = req.headers?.authorization
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    if (safeStringEqual(requiredToken, authHeader.slice(7).trim())) return true
  }
  const altHeader = req.headers?.['x-access-token']
  if (typeof altHeader === 'string' && safeStringEqual(requiredToken, altHeader.trim())) return true
  return false
}

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.end(JSON.stringify(data))
}

function defaultErrorCode(status: number): string {
  switch (status) {
    case 400: return 'BAD_REQUEST'
    case 401: return 'UNAUTHORIZED'
    case 402: return 'INSUFFICIENT_BALANCE'
    case 403: return 'FORBIDDEN'
    case 405: return 'METHOD_NOT_ALLOWED'
    case 409: return 'CONFLICT'
    case 415: return 'UNSUPPORTED_MEDIA_TYPE'
    case 422: return 'CONTENT_REJECTED'
    case 429: return 'RATE_LIMITED'
    case 503: return 'SERVICE_UNAVAILABLE'
    case 504: return 'GATEWAY_TIMEOUT'
    default: return status >= 500 ? 'UPSTREAM_ERROR' : 'REQUEST_ERROR'
  }
}

function sendError(res: ServerResponse, status: number, message: string, code = defaultErrorCode(status)): void {
  sendJson(res, status, { error: { code, message } })
}

async function readRequest(req: IncomingMessage): Promise<RedrawRequest | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    const bytes: Buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += bytes.length
    if (size > MAX_REQUEST_BYTES) {
      req.resume()
      return null
    }
    chunks.push(bytes)
  }

  const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Partial<RedrawRequest> | null
  if (!payload || typeof payload.referenceImage !== 'string' || payload.referenceImage.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(payload.referenceImage) ||
    !Buffer.from(payload.referenceImage.slice(0, 12), 'base64').subarray(0, 8).equals(PNG_SIGNATURE) ||
    (payload.extraPrompt !== undefined && (typeof payload.extraPrompt !== 'string' || payload.extraPrompt.length > 500))) {
    return null
  }
  return {
    referenceImage: payload.referenceImage,
    extraPrompt: payload.extraPrompt,
  }
}

class DownloadError extends Error {}

class ProviderError extends Error {
  constructor(message: string, status: number, retryable = false) {
    super(message)
    this.status = status
    this.retryable = retryable
  }
  readonly status: number
  readonly retryable: boolean
}

async function readProviderResult(fetchImpl: typeof fetch, url: URL, init: RequestInit): Promise<ProviderResult> {
  let response: Response
  try {
    response = await fetchImpl(url, { ...init, redirect: 'error' })
  } catch (error) {
    const timedOut = init.signal?.aborted || (error instanceof Error && error.name === 'TimeoutError')
    throw new ProviderError(timedOut ? '连接 AI 绘图服务超时。' : '游戏服务无法连接 AI 绘图节点。', 502, true)
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    switch (response.status) {
      case 401:
      case 403:
        throw new ProviderError('AI 重绘服务的密钥验证失败，请联系维护者。', 502)
      case 402:
        throw new ProviderError('AI 绘图账户的额度不足，请联系维护者。', 502)
      case 429:
        throw new ProviderError('AI 重绘服务繁忙，请稍后再试。', 502, true)
      case 504:
        throw new ProviderError('AI 绘图服务响应超时，请稍后重试。', 502, true)
      default:
        throw new ProviderError(`AI 绘图服务返回 HTTP ${response.status}。`, 502, response.status >= 500)
    }
  }
  try {
    const data: unknown = await response.json()
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid response')
    return data as ProviderResult
  } catch {
    if (init.signal?.aborted) throw new ProviderError('读取 AI 绘图结果超时。', 504, true)
    throw new ProviderError('AI 绘图节点返回了无法读取的响应，请稍后重试。', 502, true)
  }
}

async function downloadImage(url: string, hosts: Set<string>, fetchImpl: typeof fetch) {
  let imageUrl = new URL(url)
  const signal = AbortSignal.timeout(30_000)
  let image: Response
  for (let hops = 0; ; hops++) {
    const host = imageUrl.hostname
    if (imageUrl.protocol !== 'https:' || imageUrl.username || imageUrl.password || imageUrl.port ||
      !(hosts.has(host) || /^file[0-9]+\.aitohumanize\.com$/.test(host))) {
      throw new DownloadError(`图片地址未获允许（${host}）`)
    }
    image = await fetchImpl(imageUrl, { signal, redirect: 'manual' })
    if (![301, 302, 303, 307, 308].includes(image.status)) break
    const location = image.headers.get('location')
    await image.body?.cancel()
    if (!location || hops >= 3) throw new DownloadError('图片地址跳转异常')
    imageUrl = new URL(location, imageUrl)
  }
  if (!image.ok || !image.body) {
    await image.body?.cancel()
    throw new DownloadError(`图片服务器响应 HTTP ${image.status}`)
  }
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of image.body) {
    size += chunk.byteLength
    if (size > MAX_IMAGE_BYTES) throw new DownloadError('图片超过 16 MiB')
    chunks.push(Buffer.from(chunk))
  }

  const bytes = Buffer.concat(chunks, size)
  let mime: string
  if (bytes.subarray(0, 8).equals(PNG_SIGNATURE)) mime = 'image/png'
  else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) mime = 'image/jpeg'
  else if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') mime = 'image/webp'
  else if (/^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) mime = 'image/gif'
  else throw new DownloadError('图片服务器返回了无法识别的文件')
  return { bytes, mime }
}

export interface AiRedrawOptions {
  isAuthenticated?: (req: IncomingMessage) => boolean
}

export function createAiRedrawMiddleware(
  env: AiRedrawEnv = process.env,
  fetchImpl: typeof fetch = fetch,
  options: AiRedrawOptions = {},
) {
  const apiKey = env.GRSAI_API_KEY?.trim()
  const endpoint = new URL('/v1/api/generate', env.GRSAI_BASE_URL?.trim() || 'https://grsai.dakka.com.cn')
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) {
    throw new Error('GRSAI_BASE_URL must be an HTTPS URL')
  }
  const model = env.GRSAI_MODEL?.trim() || 'nano-banana-2.1'
  const imageHosts = new Set([
    'file1.aitohumanize.com',
    'file8.aitohumanize.com',
    ...(env.GRSAI_IMAGE_HOSTS ?? '').split(',').map((host) => host.trim().toLowerCase()).filter(Boolean),
  ])

  const pending = new Map<string, RedrawTask>()
  const authorization = `Bearer ${apiKey}`
  const parsedPrice = Number(env.AI_REDRAW_PRICE_CENTS)
  const priceCents = Number.isInteger(parsedPrice) && parsedPrice >= 0 ? parsedPrice : DEFAULT_PRICE_CENTS
  const parsedInitial = Number(env.AI_REDRAW_INITIAL_BALANCE_CENTS)
  const initialBalanceCents = Number.isInteger(parsedInitial) && parsedInitial >= 0 ? parsedInitial : 0
  const requireBalance = env.AI_REDRAW_REQUIRE_BALANCE === '1' || env.AI_REDRAW_REQUIRE_BALANCE === 'true'
  const redeemCodes = parseRedeemCodes(env.AI_REDRAW_REDEEM_CODES)
  const ledgerFile = env.AI_REDRAW_LEDGER_FILE?.trim() || undefined
  const rawQrUrl = env.AI_REDRAW_PAYMENT_QR_URL?.trim() || ''
  const paymentQrUrl = /^(\/[A-Za-z0-9._/-]+|https:\/\/[^\s]+|data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*)$/.test(rawQrUrl)
    ? rawQrUrl
    : null
  const billing = loadBillingState(ledgerFile, initialBalanceCents)
  const allowedOrigins = new Set(
    (env.AI_REDRAW_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )
  const trustProxy = env.AI_REDRAW_TRUST_PROXY === '1' || env.AI_REDRAW_TRUST_PROXY === 'true'
  const accessToken = env.AI_REDRAW_ACCESS_TOKEN?.trim() || undefined
  const isAuthenticated = options.isAuthenticated
  const hasCallerAccess = (req: IncomingMessage): boolean => {
    if (accessToken && hasValidAccessToken(req, accessToken)) return true
    if (isAuthenticated) return isAuthenticated(req)
    return !accessToken
  }
  const redrawLimiter = createRateLimiter(parsePositiveInt(env.AI_REDRAW_MAX_PER_MINUTE, DEFAULT_MAX_REDRAW_PER_MINUTE))
  const redeemLimiter = createRateLimiter(parsePositiveInt(env.AI_REDRAW_REDEEM_MAX_PER_MINUTE, DEFAULT_MAX_REDEEM_PER_MINUTE))

  function releaseReservation(task: RedrawTask): void {
    if (task.reservedCents > 0) {
      billing.reservedCents = Math.max(0, billing.reservedCents - task.reservedCents)
      task.reservedCents = 0
    }
  }

  function billingSnapshot() {
    return {
      priceCents,
      priceLabel: `${formatCny(priceCents)}/次`,
      requireBalance,
      balanceCents: billing.balanceCents,
      availableBalanceCents: Math.max(0, billing.balanceCents - billing.reservedCents),
      totalChargedCents: billing.totalChargedCents,
      generationCount: billing.generationCount,
      canRedeem: redeemCodes.size > 0,
      paymentQrUrl,
      history: billing.history.slice(0, 10),
    }
  }

  function taskImage(result: ProviderResult): string | undefined {
    if (result.status === 'violation') {
      throw new ProviderError('服务未接受这张参考图或补充要求，请调整后重试。', 422)
    }
    if (result.status === 'failed') throw new ProviderError('AI 绘图任务失败，请稍后重新生成。', 502)
    if (result.status === 'succeeded') {
      const url = result.results?.[0]?.url
      if (typeof url === 'string' && url) return url
      throw new ProviderError('AI 绘图任务已完成，但没有返回图片。', 502, true)
    }
    return undefined
  }

  async function pollResult(id: string): Promise<string> {
    const url = new URL('/v1/api/result', endpoint)
    url.searchParams.set('id', id)
    const deadline = AbortSignal.timeout(POLL_TIMEOUT_MS)
    let errors = 0
    while (!deadline.aborted) {
      try {
        const result = await readProviderResult(fetchImpl, url, {
          headers: { Authorization: authorization },
          signal: AbortSignal.any([deadline, AbortSignal.timeout(API_TIMEOUT_MS)]),
        })
        const image = taskImage(result)
        if (image) return image
        if (!['running', 'pending', 'queued', 'processing'].includes(result.status ?? '')) {
          throw new ProviderError('AI 绘图节点返回了未知的任务状态。', 502, true)
        }
        errors = 0
      } catch (error) {
        if (!(error instanceof ProviderError) || !error.retryable) throw error
        if (deadline.aborted) break
        if (++errors >= 3) throw error
      }
      await delay(POLL_INTERVAL_MS, undefined, { signal: deadline }).catch(() => undefined)
    }
    throw new ProviderError('等待出图超时，任务仍可查询。', 504, true)
  }

  async function completeTask(task: RedrawTask, payload: RedrawRequest) {
    if (!task.providerId && !task.imageUrl) {
      const result = await readProviderResult(fetchImpl, endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authorization },
        body: JSON.stringify({
          model,
          prompt: buildRedrawPrompt(payload),
          images: [`data:image/png;base64,${payload.referenceImage}`],
          aspectRatio: '1:1',
          imageSize: '1K',
          replyType: 'async',
        }),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      })
      task.imageUrl = taskImage(result)
      if (typeof result.id === 'string' && result.id) task.providerId = result.id
    }
    if (!task.imageUrl && task.providerId) task.imageUrl = await pollResult(task.providerId)
    if (!task.imageUrl) throw new ProviderError('AI 绘图服务没有返回可查询的任务，请稍后重试。', 502)
    try {
      return await downloadImage(task.imageUrl, imageHosts, fetchImpl)
    } catch (error) {
      const reason = error instanceof DownloadError ? error.message : '连接图片服务器失败或超时'
      throw new ProviderError(`AI 已生成图片，但未能下载。${reason}。请保持参考图和要求不变，再点生成以重试下载。`, 502, true)
    }
  }

  return async (req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> => {
    const path = req.url?.split('?')[0]
    if (
      path !== '/api/pixel-redraw' &&
      path !== '/api/pixel-redraw/env' &&
      path !== '/api/pixel-redraw/billing' &&
      path !== '/api/pixel-redraw/billing/redeem'
    ) {
      next()
      return
    }
    res.setHeader('Cache-Control', 'no-store')
    if (!isOriginAllowed(req, allowedOrigins)) {
      sendError(res, 403, '不允许跨站访问 AI 重绘接口。', 'ORIGIN_FORBIDDEN')
      return
    }
    if (path === '/api/pixel-redraw/env' && req.method === 'GET') {
      sendJson(res, 200, {
        available: Boolean(apiKey),
        requiresToken: Boolean(accessToken),
        requiresAuth: Boolean(isAuthenticated),
      })
      return
    }
    if (path === '/api/pixel-redraw/billing' && req.method === 'GET') {
      sendJson(res, 200, billingSnapshot())
      return
    }
    if (path === '/api/pixel-redraw/billing/redeem' && req.method === 'POST') {
      const limit = redeemLimiter(getClientKey(req, trustProxy))
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec))
        sendError(res, 429, '兑换尝试过于频繁，请稍后再试。', 'RATE_LIMITED')
        return
      }
      if (!hasCallerAccess(req)) {
        sendError(
          res,
          401,
          isAuthenticated ? '请先登录账号或提供有效访问令牌后再兑换额度。' : '需要有效的访问令牌才能兑换额度。',
          'UNAUTHORIZED',
        )
        return
      }
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
        sendError(res, 415, '请求格式不受支持。')
        return
      }
      const body = await readJsonBody(req).catch(() => null)
      const rawCode = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : ''
      const matched = rawCode ? lookupRedeemCode(redeemCodes, rawCode) : undefined
      if (!matched) {
        sendError(res, 400, '兑换码无效。')
        return
      }
      if (billing.redeemedCodes.includes(matched.code)) {
        sendError(res, 409, '该兑换码已被使用。')
        return
      }
      billing.redeemedCodes.push(matched.code)
      billing.balanceCents += matched.amount
      persistBillingState(ledgerFile, billing)
      sendJson(res, 200, { ...billingSnapshot(), addedCents: matched.amount })
      return
    }
    if (path !== '/api/pixel-redraw' || req.method !== 'POST') {
      sendError(res, 405, '请求方式不受支持。')
      return
    }
    if (!apiKey) {
      sendError(res, 503, 'AI 重绘服务尚未配置。')
      return
    }
    if (!hasCallerAccess(req)) {
      sendError(
        res,
        401,
        isAuthenticated ? '请先登录账号或提供有效访问令牌后再使用 AI 重绘。' : '需要有效的访问令牌才能调用 AI 重绘。',
        'UNAUTHORIZED',
      )
      return
    }
    const limit = redrawLimiter(getClientKey(req, trustProxy))
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec))
      sendError(res, 429, '生成请求过于频繁，请稍后再试。', 'RATE_LIMITED')
      return
    }
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
      sendError(res, 415, '请求格式不受支持。')
      return
    }

    const payload = await readRequest(req).catch(() => null)
    if (!payload) {
      sendError(res, 400, '参考图或重绘参数无效，请重新导入图片后重试。')
      return
    }

    const key = createHash('sha256').update(JSON.stringify(payload)).digest('hex')
    const now = Date.now()
    for (const [taskKey, entry] of pending) {
      if (entry.expires <= now && !entry.work) {
        releaseReservation(entry)
        pending.delete(taskKey)
      }
    }
    let task = pending.get(key)
    if (!task) {
      let reservedCents = 0
      if (requireBalance) {
        if (billing.balanceCents - billing.reservedCents < priceCents) {
          sendError(res, 402, `额度不足，每次生成需 ${formatCny(priceCents)}，请先兑换或联系管理员充值。`, 'INSUFFICIENT_BALANCE')
          return
        }
        reservedCents = priceCents
        billing.reservedCents += reservedCents
      }
      if (pending.size >= MAX_PENDING_TASKS) {
        if (reservedCents > 0) billing.reservedCents = Math.max(0, billing.reservedCents - reservedCents)
        sendError(res, 503, '当前重绘任务较多，请稍后重试。')
        return
      }
      task = { expires: now + TASK_RETENTION_MS, reservedCents }
      pending.set(key, task)
    }
    const work = task.work ??= completeTask(task, payload)
    try {
      const { bytes, mime } = await work
      if (!task.charged) {
        task.charged = true
        releaseReservation(task)
        billing.generationCount += 1
        billing.totalChargedCents += priceCents
        if (requireBalance || billing.balanceCents >= priceCents) {
          billing.balanceCents = Math.max(0, billing.balanceCents - priceCents)
        }
        billing.history.unshift({
          id: key.slice(0, 8),
          timestamp: Date.now(),
          priceCents,
          label: payload.extraPrompt?.trim().slice(0, 24) || 'AI 角色建模',
        })
        if (billing.history.length > 20) billing.history.length = 20
        persistBillingState(ledgerFile, billing)
      }
      if (!res.destroyed) {
        if (pending.get(key) === task) pending.delete(key)
        res.statusCode = 200
        res.setHeader('Content-Type', mime)
        res.setHeader('X-Redraw-Price-Cents', String(priceCents))
        res.end(bytes)
      }
    } catch (error) {
      const known = error instanceof ProviderError ? error : null
      const canResume = known?.retryable && (task.providerId || task.imageUrl)
      if (!canResume && pending.get(key) === task) {
        releaseReservation(task)
        pending.delete(key)
      }
      if (res.destroyed) return
      const hint = canResume && !task.imageUrl ? '请保持参考图和要求不变，再点生成以继续查询。' : ''
      sendError(res, known?.status ?? 502, (known?.message ?? '游戏服务处理绘图结果时出错，请重试。') + hint)
    } finally {
      if (task.work === work) task.work = undefined
    }
  }
}
