import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname } from 'node:path'

export type UserRole = 'player' | 'admin'

export interface AuthEnv {
  BTW_AUTH_STORE_FILE?: string
  BTW_ADMIN_USERNAME?: string
  BTW_ADMIN_PASSWORD?: string
  BTW_ALLOWED_ORIGINS?: string
  BTW_COOKIE_SECURE?: string
  BTW_AUTH_SESSION_TTL_MS?: string
  BTW_AUTH_LOGIN_MAX_PER_MINUTE?: string
  BTW_AUTH_REGISTER_MAX_PER_MINUTE?: string
  [key: string]: string | undefined
}

export interface StoredProgress {
  completedLevels: number[]
  bestShards: Record<number, number>
}

interface StoredUser {
  id: string
  username: string
  usernameLower: string
  role: UserRole
  passwordHash: string
  phone?: string
  disabled: boolean
  createdAt: number
  progress: StoredProgress
  progressUpdatedAt: number | null
}

interface StoredSession {
  tokenHash: string
  userId: string
  createdAt: number
  expiresAt: number
}

export interface AuditLogEntry {
  id: string
  ts: number
  action: string
  actorId: string | null
  actorRole: UserRole | null
  targetId: string | null
  detail: string
  status: number
}

interface PersistedAuthStore {
  users: StoredUser[]
  sessions: StoredSession[]
  auditLogs: AuditLogEntry[]
}

export interface PublicUser {
  id: string
  username: string
  role: UserRole
  phoneMasked: string | null
  disabled: boolean
  createdAt: number
  completedCount: number
}

const SESSION_COOKIE_NAME = 'btw_session'
const DEFAULT_SESSION_TTL_MS = 24 * 60 * 60 * 1000
const DEFAULT_LOGIN_LIMIT = 15
const DEFAULT_REGISTER_LIMIT = 10
const RATE_WINDOW_MS = 60_000
const MAX_BODY_BYTES = 16 * 1024
const MAX_AUDIT_LOGS = 200
const MAX_LEVEL_ID = 30
const USERNAME_RE = /^[A-Za-z0-9_-]{3,24}$/
const PHONE_RE = /^1[3-9]\d{9}$/

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(password, salt, 64).toString('hex')
  return `scrypt$${salt}$${derived}`
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt' || !parts[1] || !parts[2]) return false
  const derived = scryptSync(password, parts[1], 64)
  const expected = Buffer.from(parts[2], 'hex')
  if (derived.length !== expected.length) return false
  return timingSafeEqual(derived, expected)
}

export function maskPhone(phone: string | undefined): string | null {
  if (!phone || !PHONE_RE.test(phone)) return null
  return `${phone.slice(0, 3)}****${phone.slice(7)}`
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : fallback
}

function sanitizeProgress(input: unknown): StoredProgress {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { completedLevels: [], bestShards: {} }
  }
  const obj = input as { completedLevels?: unknown; bestShards?: unknown }
  const levelSet = new Set<number>()
  if (Array.isArray(obj.completedLevels)) {
    for (const item of obj.completedLevels) {
      if (typeof item === 'number' && Number.isInteger(item) && item >= 1 && item <= MAX_LEVEL_ID) {
        levelSet.add(item)
      }
    }
  }
  const bestShards: Record<number, number> = {}
  if (obj.bestShards && typeof obj.bestShards === 'object' && !Array.isArray(obj.bestShards)) {
    for (const [k, v] of Object.entries(obj.bestShards)) {
      const levelId = Number(k)
      if (
        Number.isInteger(levelId) &&
        levelId >= 1 &&
        levelId <= MAX_LEVEL_ID &&
        typeof v === 'number' &&
        Number.isInteger(v) &&
        v > 0
      ) {
        bestShards[levelId] = Math.min(16, v)
      }
    }
  }
  return {
    completedLevels: [...levelSet].sort((a, b) => a - b),
    bestShards,
  }
}

function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    phoneMasked: maskPhone(user.phone),
    disabled: user.disabled,
    createdAt: user.createdAt,
    completedCount: user.progress.completedLevels.length,
  }
}

function parseCookies(header: string | undefined): Map<string, string> {
  const map = new Map<string, string>()
  if (!header) return map
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const val = part.slice(idx + 1).trim()
    if (key && val) map.set(key, val)
  }
  return map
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

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.end(JSON.stringify(data))
}

function sendError(res: ServerResponse, status: number, code: string, message: string): void {
  sendJson(res, status, { error: { code, message } })
}

function loadStore(storeFile: string | undefined): PersistedAuthStore {
  const empty: PersistedAuthStore = { users: [], sessions: [], auditLogs: [] }
  if (!storeFile) return empty
  try {
    const parsed = JSON.parse(readFileSync(storeFile, 'utf8')) as Partial<PersistedAuthStore>
    if (!parsed || typeof parsed !== 'object') return empty
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs.slice(0, MAX_AUDIT_LOGS) : [],
    }
  } catch {
    return empty
  }
}

function persistStore(storeFile: string | undefined, store: PersistedAuthStore): void {
  if (!storeFile) return
  const tmpFile = `${storeFile}.${process.pid}.${Date.now()}.tmp`
  try {
    mkdirSync(dirname(storeFile), { recursive: true })
    writeFileSync(tmpFile, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 })
    renameSync(tmpFile, storeFile)
  } catch (error) {
    try {
      unlinkSync(tmpFile)
    } catch {
      // Temp file may not exist.
    }
    console.warn('Failed to persist auth store:', error instanceof Error ? error.message : 'unknown error')
  }
}

function sanitizeQuery(raw: string | null): string {
  return (raw ?? '').trim().slice(0, 32).toLowerCase()
}

function safeDecodeSegment(raw: string | undefined): string | null {
  if (!raw) return null
  try {
    const decoded = decodeURIComponent(raw)
    return decoded.length > 0 && decoded.length <= 64 ? decoded : null
  } catch {
    return null
  }
}

type JsonBodyResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number; code: string; message: string }

async function readJsonBodySafe(req: IncomingMessage): Promise<JsonBodyResult> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += bytes.length
    if (size > MAX_BODY_BYTES) {
      req.resume()
      return { ok: false, status: 413, code: 'PAYLOAD_TOO_LARGE', message: '请求体过大。' }
    }
    chunks.push(bytes)
  }
  if (size === 0) return { ok: true, data: {} }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, code: 'BAD_REQUEST', message: '请求 JSON 格式无效。' }
    }
    return { ok: true, data: parsed as Record<string, unknown> }
  } catch {
    return { ok: false, status: 400, code: 'BAD_REQUEST', message: '请求 JSON 格式无效。' }
  }
}

export function createAuthService(env: AuthEnv = process.env) {
  const storeFile = env.BTW_AUTH_STORE_FILE?.trim() || undefined
  const sessionTtlMs = parsePositiveInt(env.BTW_AUTH_SESSION_TTL_MS, DEFAULT_SESSION_TTL_MS)
  const cookieSecure = env.BTW_COOKIE_SECURE === '1' || env.BTW_COOKIE_SECURE === 'true'
  const allowedOrigins = new Set(
    (env.BTW_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )
  const loginLimiter = createRateLimiter(parsePositiveInt(env.BTW_AUTH_LOGIN_MAX_PER_MINUTE, DEFAULT_LOGIN_LIMIT))
  const registerLimiter = createRateLimiter(parsePositiveInt(env.BTW_AUTH_REGISTER_MAX_PER_MINUTE, DEFAULT_REGISTER_LIMIT))
  const dummyPasswordHash = hashPassword('__btw_dummy_timing_pad__')

  const store = loadStore(storeFile)

  // Optional environment-provided admin account (never hardcoded in source).
  const envAdminName = env.BTW_ADMIN_USERNAME?.trim()
  const envAdminPass = env.BTW_ADMIN_PASSWORD
  if (envAdminName && USERNAME_RE.test(envAdminName) && typeof envAdminPass === 'string' && envAdminPass.length >= 8) {
    const lower = envAdminName.toLowerCase()
    const existing = store.users.find((u) => u.usernameLower === lower)
    if (existing) {
      existing.role = 'admin'
      existing.disabled = false
      if (!verifyPassword(envAdminPass, existing.passwordHash)) {
        existing.passwordHash = hashPassword(envAdminPass)
      }
    } else {
      store.users.push({
        id: `u_${randomUUID().slice(0, 8)}`,
        username: envAdminName,
        usernameLower: lower,
        role: 'admin',
        passwordHash: hashPassword(envAdminPass),
        disabled: false,
        createdAt: Date.now(),
        progress: { completedLevels: [], bestShards: {} },
        progressUpdatedAt: null,
      })
    }
    persistStore(storeFile, store)
  }

  function sweepExpiredSessions(now = Date.now()): void {
    const before = store.sessions.length
    store.sessions = store.sessions.filter((s) => s.expiresAt > now)
    if (store.sessions.length !== before) persistStore(storeFile, store)
  }

  function audit(
    action: string,
    status: number,
    detail: string,
    actor: StoredUser | null = null,
    targetId: string | null = null,
    persist = true,
  ): void {
    store.auditLogs.unshift({
      id: randomUUID().slice(0, 8),
      ts: Date.now(),
      action,
      actorId: actor?.id ?? null,
      actorRole: actor?.role ?? null,
      targetId,
      detail: detail.slice(0, 120),
      status,
    })
    if (store.auditLogs.length > MAX_AUDIT_LOGS) store.auditLogs.length = MAX_AUDIT_LOGS
    if (persist) persistStore(storeFile, store)
  }

  function issueSession(res: ServerResponse, user: StoredUser): StoredSession {
    sweepExpiredSessions()
    const token = randomBytes(32).toString('base64url')
    const now = Date.now()
    const session: StoredSession = {
      tokenHash: hashToken(token),
      userId: user.id,
      createdAt: now,
      expiresAt: now + sessionTtlMs,
    }
    store.sessions.push(session)
    persistStore(storeFile, store)
    const maxAgeSec = Math.floor(sessionTtlMs / 1000)
    const cookieParts = [
      `${SESSION_COOKIE_NAME}=${token}`,
      'HttpOnly',
      'SameSite=Lax',
      'Path=/',
      `Max-Age=${maxAgeSec}`,
    ]
    if (cookieSecure) cookieParts.push('Secure')
    res.setHeader('Set-Cookie', cookieParts.join('; '))
    return session
  }

  function clearSessionCookie(res: ServerResponse): void {
    const parts = [`${SESSION_COOKIE_NAME}=`, 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=0']
    if (cookieSecure) parts.push('Secure')
    res.setHeader('Set-Cookie', parts.join('; '))
  }

  function getSession(req: IncomingMessage): { session: StoredSession; user: StoredUser } | null {
    sweepExpiredSessions()
    const token = parseCookies(req.headers?.cookie).get(SESSION_COOKIE_NAME)
    if (!token) return null
    const tokenHash = hashToken(token)
    const session = store.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > Date.now())
    if (!session) return null
    const user = store.users.find((u) => u.id === session.userId && !u.disabled)
    if (!user) return null
    return { session, user }
  }

  const middleware = async (req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> => {
    let parsedUrl: URL
    try {
      parsedUrl = new URL(req.url || '/', 'http://localhost')
    } catch {
      sendError(res, 400, 'BAD_REQUEST', '请求路径无效。')
      return
    }
    const pathname = parsedUrl.pathname
    const isAuthPath = pathname.startsWith('/api/auth/')
    const isMePath = pathname === '/api/me/progress'
    const userProgressMatch = /^\/api\/users\/([^/]+)\/progress$/.exec(pathname)
    const isAdminPath = pathname.startsWith('/api/admin/')
    const adminStatusMatch = /^\/api\/admin\/users\/([^/]+)\/status$/.exec(pathname)

    if (!isAuthPath && !isMePath && !userProgressMatch && !isAdminPath) {
      next()
      return
    }

    if (req.method !== 'GET' && req.method !== 'HEAD' && !isOriginAllowed(req, allowedOrigins)) {
      sendError(res, 403, 'ORIGIN_FORBIDDEN', '不允许跨站调用账户接口。')
      return
    }

    // 1. Register (always assigns player role).
    if (pathname === '/api/auth/register' && req.method === 'POST') {
      const clientIp = req.socket?.remoteAddress || 'local'
      const limit = registerLimiter(clientIp)
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec))
        sendError(res, 429, 'RATE_LIMITED', '注册请求过于频繁，请稍后再试。')
        return
      }
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
        sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', '请求格式不受支持。')
        return
      }
      const bodyResult = await readJsonBodySafe(req)
      if (!bodyResult.ok) {
        sendError(res, bodyResult.status, bodyResult.code, bodyResult.message)
        return
      }
      const body = bodyResult.data
      const username = typeof body.username === 'string' ? body.username.trim() : ''
      const password = typeof body.password === 'string' ? body.password : ''
      const rawPhone = typeof body.phone === 'string' ? body.phone.trim() : ''

      if (!USERNAME_RE.test(username)) {
        sendError(res, 400, 'INVALID_USERNAME', '用户名需为 3–24 位字母、数字、下划线或连字符。')
        return
      }
      if (password.length < 8 || password.length > 72) {
        sendError(res, 400, 'INVALID_PASSWORD', '密码长度需在 8–72 个字符之间。')
        return
      }
      if (rawPhone && !PHONE_RE.test(rawPhone)) {
        sendError(res, 400, 'INVALID_PHONE', '手机号格式无效（需为 11 位中国大陆手机号）。')
        return
      }
      const lower = username.toLowerCase()
      if (store.users.some((u) => u.usernameLower === lower)) {
        sendError(res, 409, 'CONFLICT', '该用户名已被注册。')
        return
      }

      const user: StoredUser = {
        id: `u_${randomUUID().slice(0, 8)}`,
        username,
        usernameLower: lower,
        role: 'player',
        passwordHash: hashPassword(password),
        phone: rawPhone || undefined,
        disabled: false,
        createdAt: Date.now(),
        progress: { completedLevels: [], bestShards: {} },
        progressUpdatedAt: null,
      }
      store.users.push(user)
      const session = issueSession(res, user)
      audit('REGISTER', 201, `新用户注册：${user.username}`, user, user.id)
      sendJson(res, 201, { user: toPublicUser(user), expiresAt: session.expiresAt })
      return
    }

    // 2. Login.
    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const clientIp = req.socket?.remoteAddress || 'local'
      const limit = loginLimiter(clientIp)
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec))
        sendError(res, 429, 'RATE_LIMITED', '登录尝试过于频繁，请稍后再试。')
        return
      }
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
        sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', '请求格式不受支持。')
        return
      }
      const bodyResult = await readJsonBodySafe(req)
      if (!bodyResult.ok) {
        sendError(res, bodyResult.status, bodyResult.code, bodyResult.message)
        return
      }
      const body = bodyResult.data
      const username = typeof body.username === 'string' ? body.username.trim() : ''
      const password = typeof body.password === 'string' ? body.password : ''
      if (!username || !password) {
        sendError(res, 400, 'BAD_REQUEST', '请输入用户名和密码。')
        return
      }
      const user = store.users.find((u) => u.usernameLower === username.toLowerCase())
      const passwordMatches = verifyPassword(password, user?.passwordHash ?? dummyPasswordHash)
      if (!user || !passwordMatches) {
        audit('LOGIN_FAILED', 401, `登录失败：${username.slice(0, 24)}`)
        sendError(res, 401, 'INVALID_CREDENTIALS', '用户名或密码错误。')
        return
      }
      if (user.disabled) {
        audit('LOGIN_DISABLED', 403, `禁用账号尝试登录：${user.username}`, user, user.id)
        sendError(res, 403, 'ACCOUNT_DISABLED', '该账号已被管理员停用。')
        return
      }
      const session = issueSession(res, user)
      audit('LOGIN', 200, `登录成功：${user.username}`, user, user.id)
      sendJson(res, 200, { user: toPublicUser(user), expiresAt: session.expiresAt })
      return
    }

    // 3. Logout.
    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      const token = parseCookies(req.headers?.cookie).get(SESSION_COOKIE_NAME)
      const current = getSession(req)
      if (token) {
        const tokenHash = hashToken(token)
        store.sessions = store.sessions.filter((s) => s.tokenHash !== tokenHash)
        persistStore(storeFile, store)
      }
      clearSessionCookie(res)
      if (current) audit('LOGOUT', 200, `退出登录：${current.user.username}`, current.user, current.user.id)
      sendJson(res, 200, { ok: true })
      return
    }

    // 4. Current session check.
    if (pathname === '/api/auth/me' && req.method === 'GET') {
      const current = getSession(req)
      if (!current) {
        sendError(res, 401, 'UNAUTHENTICATED', '请先登录。')
        return
      }
      sendJson(res, 200, {
        authenticated: true,
        user: toPublicUser(current.user),
        expiresAt: current.session.expiresAt,
      })
      return
    }

    // Require valid authenticated session for all routes below.
    const current = getSession(req)
    if (!current) {
      audit('UNAUTHENTICATED_ACCESS', 401, `未登录访问：${pathname}`, null, null, false)
      sendError(res, 401, 'UNAUTHENTICATED', '未登录或会话已过期，请先登录。')
      return
    }

    // 5. Self cloud progress sync.
    if (isMePath && req.method === 'GET') {
      sendJson(res, 200, {
        userId: current.user.id,
        progress: current.user.progress,
        updatedAt: current.user.progressUpdatedAt,
      })
      return
    }
    if (isMePath && req.method === 'PUT') {
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
        sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', '请求格式不受支持。')
        return
      }
      const bodyResult = await readJsonBodySafe(req)
      if (!bodyResult.ok) {
        sendError(res, bodyResult.status, bodyResult.code, bodyResult.message)
        return
      }
      const body = bodyResult.data
      const incoming = sanitizeProgress(body.progress ?? body)
      const levelSet = new Set([...current.user.progress.completedLevels, ...incoming.completedLevels])
      const mergedShards: Record<number, number> = { ...current.user.progress.bestShards }
      for (const [k, v] of Object.entries(incoming.bestShards)) {
        const id = Number(k)
        mergedShards[id] = Math.max(mergedShards[id] ?? 0, v)
      }
      current.user.progress = {
        completedLevels: [...levelSet].sort((a, b) => a - b),
        bestShards: mergedShards,
      }
      current.user.progressUpdatedAt = Date.now()
      persistStore(storeFile, store)
      audit('PROGRESS_SYNC', 200, `同步进度（已通 ${current.user.progress.completedLevels.length}/30）`, current.user, current.user.id)
      sendJson(res, 200, {
        userId: current.user.id,
        progress: current.user.progress,
        updatedAt: current.user.progressUpdatedAt,
      })
      return
    }

    // 6. Ownership-checked user progress read (blocks ID tampering / IDOR).
    if (userProgressMatch && req.method === 'GET') {
      const targetId = safeDecodeSegment(userProgressMatch[1])
      if (!targetId) {
        sendError(res, 400, 'BAD_REQUEST', '用户 ID 参数无效。')
        return
      }
      if (current.user.role !== 'admin' && targetId !== current.user.id) {
        audit('IDOR_BLOCKED', 403, `越权读取被拦截：请求 ${targetId}`, current.user, targetId)
        sendError(res, 403, 'FORBIDDEN', '无权访问其他用户的进度数据。')
        return
      }
      const targetUser = store.users.find((u) => u.id === targetId)
      if (!targetUser) {
        sendError(res, 404, 'NOT_FOUND', '用户不存在。')
        return
      }
      sendJson(res, 200, {
        userId: targetUser.id,
        username: targetUser.username,
        progress: targetUser.progress,
        updatedAt: targetUser.progressUpdatedAt,
      })
      return
    }

    // 7. Admin-only endpoints (backend RBAC enforced per route).
    if (isAdminPath) {
      if (current.user.role !== 'admin') {
        audit('ADMIN_FORBIDDEN', 403, `非管理员访问管理接口：${pathname}`, current.user, null)
        sendError(res, 403, 'FORBIDDEN', '需要管理员权限。')
        return
      }

      if (pathname === '/api/admin/overview' && req.method === 'GET') {
        sweepExpiredSessions()
        sendJson(res, 200, {
          userCount: store.users.length,
          disabledCount: store.users.filter((u) => u.disabled).length,
          activeSessionCount: store.sessions.length,
          auditCount: store.auditLogs.length,
        })
        return
      }

      if (pathname === '/api/admin/users' && req.method === 'GET') {
        const q = sanitizeQuery(parsedUrl.searchParams.get('q'))
        const users = store.users
          .filter((u) => !q || u.usernameLower.includes(q) || u.id.toLowerCase().includes(q))
          .map(toPublicUser)
        sendJson(res, 200, { users, query: q })
        return
      }

      if (adminStatusMatch && req.method === 'POST') {
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
          sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', '请求格式不受支持。')
          return
        }
        const targetId = safeDecodeSegment(adminStatusMatch[1])
        if (!targetId) {
          sendError(res, 400, 'BAD_REQUEST', '用户 ID 参数无效。')
          return
        }
        const target = store.users.find((u) => u.id === targetId)
        if (!target) {
          sendError(res, 404, 'NOT_FOUND', '用户不存在。')
          return
        }
        const bodyResult = await readJsonBodySafe(req)
        if (!bodyResult.ok) {
          sendError(res, bodyResult.status, bodyResult.code, bodyResult.message)
          return
        }
        const body = bodyResult.data
        if (typeof body.disabled !== 'boolean') {
          sendError(res, 400, 'BAD_REQUEST', 'disabled 参数必须为布尔值。')
          return
        }
        if (target.id === current.user.id && body.disabled) {
          sendError(res, 400, 'BAD_REQUEST', '不能停用当前登录的管理员账号。')
          return
        }
        target.disabled = body.disabled
        if (target.disabled) {
          store.sessions = store.sessions.filter((s) => s.userId !== target.id)
        }
        persistStore(storeFile, store)
        audit(
          target.disabled ? 'USER_DISABLED' : 'USER_ENABLED',
          200,
          `${target.disabled ? '停用' : '启用'}账号：${target.username}`,
          current.user,
          target.id,
        )
        sendJson(res, 200, { user: toPublicUser(target) })
        return
      }

      if (pathname === '/api/admin/audit-logs' && req.method === 'GET') {
        const q = sanitizeQuery(parsedUrl.searchParams.get('q'))
        const rawLimit = Number(parsedUrl.searchParams.get('limit') || 30)
        const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(100, rawLimit)) : 30
        const logs = store.auditLogs
          .filter((entry) =>
            !q ||
            entry.action.toLowerCase().includes(q) ||
            entry.detail.toLowerCase().includes(q) ||
            (entry.actorId?.toLowerCase().includes(q) ?? false),
          )
          .slice(0, limit)
        sendJson(res, 200, { logs, query: q })
        return
      }

      sendError(res, 404, 'NOT_FOUND', '管理接口不存在。')
      return
    }

    sendError(res, 405, 'METHOD_NOT_ALLOWED', '请求方式不受支持。')
  }

  return { middleware, getSession, audit }
}
