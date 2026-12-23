import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

export type UserRole = 'player' | 'admin'

export interface AuthEnv {
  BTW_AUTH_DB_FILE?: string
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

interface UserRow {
  id: string
  username: string
  username_lower: string
  role: UserRole
  password_hash: string
  phone: string | null
  disabled: number
  created_at: number
  progress_updated_at: number | null
  completed_levels_json: string | null
  best_shards_json: string | null
}

interface SessionRow {
  token_hash: string
  user_id: string
  created_at: number
  expires_at: number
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

interface AuditLogRow {
  id: string
  ts: number
  action: string
  actor_id: string | null
  actor_role: UserRole | null
  target_id: string | null
  detail: string
  status: number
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
const UNAUTH_AUDIT_COOLDOWN_MS = 5_000
const USERNAME_RE = /^[A-Za-z0-9_-]{3,24}$/
const PHONE_RE = /^1[3-9]\d{9}$/
const SCHEMA_SQL_PATH = fileURLToPath(new URL('./db/schema.sql', import.meta.url))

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

export function maskPhone(phone: string | null | undefined): string | null {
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

function escapeLike(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`)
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

function parseRowProgress(row: Pick<UserRow, 'completed_levels_json' | 'best_shards_json'>): StoredProgress {
  try {
    return sanitizeProgress({
      completedLevels: row.completed_levels_json ? JSON.parse(row.completed_levels_json) : [],
      bestShards: row.best_shards_json ? JSON.parse(row.best_shards_json) : {},
    })
  } catch {
    return { completedLevels: [], bestShards: {} }
  }
}

function toPublicUser(row: UserRow): PublicUser {
  const progress = parseRowProgress(row)
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    phoneMasked: maskPhone(row.phone),
    disabled: row.disabled === 1,
    createdAt: row.created_at,
    completedCount: progress.completedLevels.length,
  }
}

function toAuditLogEntry(row: AuditLogRow): AuditLogEntry {
  return {
    id: row.id,
    ts: row.ts,
    action: row.action,
    actorId: row.actor_id,
    actorRole: row.actor_role,
    targetId: row.target_id,
    detail: row.detail,
    status: row.status,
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

function openAuthDatabase(rawPath: string | undefined): DatabaseSync {
  const target = rawPath?.trim() || ':memory:'
  if (target !== ':memory:') {
    mkdirSync(dirname(target), { recursive: true })
  }
  const db = new DatabaseSync(target, { enableForeignKeyConstraints: true })
  if (target !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;')
    try {
      chmodSync(target, 0o600)
    } catch {
      // Ignore permission chmod differences on Windows filesystems.
    }
  }
  db.exec(readFileSync(SCHEMA_SQL_PATH, 'utf8'))
  return db
}

export function createAuthService(env: AuthEnv = process.env) {
  const dbPath = env.BTW_AUTH_DB_FILE?.trim() || env.BTW_AUTH_STORE_FILE?.trim() || undefined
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
  const unauthAuditSeen = new Map<string, number>()

  const db = openAuthDatabase(dbPath)
  let closed = false

  const stmtSelectUserById = db.prepare(`
    SELECT u.id, u.username, u.username_lower, u.role, u.password_hash, u.phone,
           u.disabled, u.created_at, u.progress_updated_at,
           p.completed_levels_json, p.best_shards_json
    FROM users u
    LEFT JOIN user_progress p ON p.user_id = u.id
    WHERE u.id = ?
  `)
  const stmtSelectUserByLower = db.prepare(`
    SELECT u.id, u.username, u.username_lower, u.role, u.password_hash, u.phone,
           u.disabled, u.created_at, u.progress_updated_at,
           p.completed_levels_json, p.best_shards_json
    FROM users u
    LEFT JOIN user_progress p ON p.user_id = u.id
    WHERE u.username_lower = ?
  `)
  const stmtInsertUser = db.prepare(`
    INSERT INTO users (id, username, username_lower, role, password_hash, phone, disabled, created_at, progress_updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, NULL)
  `)
  const stmtInitProgress = db.prepare(`
    INSERT OR IGNORE INTO user_progress (user_id, completed_levels_json, best_shards_json, updated_at)
    VALUES (?, '[]', '{}', NULL)
  `)
  const stmtUpsertProgress = db.prepare(`
    INSERT INTO user_progress (user_id, completed_levels_json, best_shards_json, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      completed_levels_json = excluded.completed_levels_json,
      best_shards_json = excluded.best_shards_json,
      updated_at = excluded.updated_at
  `)
  const stmtTouchUserProgress = db.prepare(`UPDATE users SET progress_updated_at = ? WHERE id = ?`)
  const stmtUpdateAdminRow = db.prepare(`UPDATE users SET role = 'admin', disabled = 0, password_hash = ? WHERE id = ?`)
  const stmtUpdateUserDisabled = db.prepare(`UPDATE users SET disabled = ? WHERE id = ?`)
  const stmtListUsers = db.prepare(`
    SELECT u.id, u.username, u.username_lower, u.role, u.password_hash, u.phone,
           u.disabled, u.created_at, u.progress_updated_at,
           p.completed_levels_json, p.best_shards_json
    FROM users u
    LEFT JOIN user_progress p ON p.user_id = u.id
    WHERE (? = '' OR u.username_lower LIKE ? ESCAPE '\\' OR LOWER(u.id) LIKE ? ESCAPE '\\')
    ORDER BY u.created_at DESC
  `)
  const stmtInsertSession = db.prepare(`
    INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)
  `)
  const stmtSelectSession = db.prepare(`
    SELECT token_hash, user_id, created_at, expires_at FROM sessions WHERE token_hash = ? AND expires_at > ?
  `)
  const stmtDeleteSession = db.prepare(`DELETE FROM sessions WHERE token_hash = ?`)
  const stmtDeleteUserSessions = db.prepare(`DELETE FROM sessions WHERE user_id = ?`)
  const stmtSweepSessions = db.prepare(`DELETE FROM sessions WHERE expires_at <= ?`)
  const stmtInsertAudit = db.prepare(`
    INSERT INTO audit_logs (id, ts, action, actor_id, actor_role, target_id, detail, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `)
  const stmtPruneAudit = db.prepare(`
    DELETE FROM audit_logs
    WHERE id NOT IN (SELECT id FROM audit_logs ORDER BY ts DESC LIMIT ?)
  `)
  const stmtListAudit = db.prepare(`
    SELECT id, ts, action, actor_id, actor_role, target_id, detail, status
    FROM audit_logs
    WHERE (? = '' OR LOWER(action) LIKE ? ESCAPE '\\' OR LOWER(detail) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(actor_id, '')) LIKE ? ESCAPE '\\')
    ORDER BY ts DESC
    LIMIT ?
  `)
  const stmtCountOverview = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM users) AS user_count,
      (SELECT COUNT(*) FROM users WHERE disabled = 1) AS disabled_count,
      (SELECT COUNT(*) FROM sessions WHERE expires_at > ?) AS active_session_count,
      (SELECT COUNT(*) FROM audit_logs) AS audit_count
  `)

  // Optional environment-provided admin account (never hardcoded in source).
  const envAdminName = env.BTW_ADMIN_USERNAME?.trim()
  const envAdminPass = env.BTW_ADMIN_PASSWORD
  if (envAdminName && USERNAME_RE.test(envAdminName) && typeof envAdminPass === 'string' && envAdminPass.length >= 8) {
    const lower = envAdminName.toLowerCase()
    const existing = stmtSelectUserByLower.get(lower) as unknown as UserRow | undefined
    if (existing) {
      const nextHash = verifyPassword(envAdminPass, existing.password_hash)
        ? existing.password_hash
        : hashPassword(envAdminPass)
      stmtUpdateAdminRow.run(nextHash, existing.id)
    } else {
      const adminId = `u_${randomUUID().slice(0, 8)}`
      stmtInsertUser.run(adminId, envAdminName, lower, 'admin', hashPassword(envAdminPass), null, Date.now())
      stmtInitProgress.run(adminId)
    }
  }

  function sweepExpiredSessions(now = Date.now()): void {
    stmtSweepSessions.run(now)
  }

  function audit(
    action: string,
    status: number,
    detail: string,
    actor: Pick<UserRow, 'id' | 'role'> | null = null,
    targetId: string | null = null,
  ): void {
    stmtInsertAudit.run(
      randomUUID().slice(0, 8),
      Date.now(),
      action,
      actor?.id ?? null,
      actor?.role ?? null,
      targetId,
      detail.slice(0, 120),
      status,
    )
    stmtPruneAudit.run(MAX_AUDIT_LOGS)
  }

  function auditUnauthenticated(pathname: string): void {
    const now = Date.now()
    const last = unauthAuditSeen.get(pathname) ?? 0
    if (now - last < UNAUTH_AUDIT_COOLDOWN_MS) return
    unauthAuditSeen.set(pathname, now)
    if (unauthAuditSeen.size > 256) {
      for (const [k, ts] of unauthAuditSeen) {
        if (now - ts >= UNAUTH_AUDIT_COOLDOWN_MS) unauthAuditSeen.delete(k)
      }
    }
    audit('UNAUTHENTICATED_ACCESS', 401, `未登录访问：${pathname}`)
  }

  function issueSession(res: ServerResponse, user: UserRow): SessionRow {
    sweepExpiredSessions()
    const token = randomBytes(32).toString('base64url')
    const now = Date.now()
    const expiresAt = now + sessionTtlMs
    const tokenHash = hashToken(token)
    stmtInsertSession.run(tokenHash, user.id, now, expiresAt)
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
    return { token_hash: tokenHash, user_id: user.id, created_at: now, expires_at: expiresAt }
  }

  function clearSessionCookie(res: ServerResponse): void {
    const parts = [`${SESSION_COOKIE_NAME}=`, 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=0']
    if (cookieSecure) parts.push('Secure')
    res.setHeader('Set-Cookie', parts.join('; '))
  }

  function getSession(req: IncomingMessage): { session: SessionRow; user: UserRow } | null {
    const now = Date.now()
    sweepExpiredSessions(now)
    const token = parseCookies(req.headers?.cookie).get(SESSION_COOKIE_NAME)
    if (!token) return null
    const session = stmtSelectSession.get(hashToken(token), now) as unknown as SessionRow | undefined
    if (!session) return null
    const user = stmtSelectUserById.get(session.user_id) as unknown as UserRow | undefined
    if (!user || user.disabled === 1) return null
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
      if (stmtSelectUserByLower.get(lower)) {
        sendError(res, 409, 'CONFLICT', '该用户名已被注册。')
        return
      }

      const id = `u_${randomUUID().slice(0, 8)}`
      const createdAt = Date.now()
      stmtInsertUser.run(id, username, lower, 'player', hashPassword(password), rawPhone || null, createdAt)
      stmtInitProgress.run(id)
      const user = stmtSelectUserById.get(id) as unknown as UserRow
      const session = issueSession(res, user)
      audit('REGISTER', 201, `新用户注册：${user.username}`, user, user.id)
      sendJson(res, 201, { user: toPublicUser(user), expiresAt: session.expires_at })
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
      const user = stmtSelectUserByLower.get(username.toLowerCase()) as unknown as UserRow | undefined
      const passwordMatches = verifyPassword(password, user?.password_hash ?? dummyPasswordHash)
      if (!user || !passwordMatches) {
        audit('LOGIN_FAILED', 401, `登录失败：${username.slice(0, 24)}`)
        sendError(res, 401, 'INVALID_CREDENTIALS', '用户名或密码错误。')
        return
      }
      if (user.disabled === 1) {
        audit('LOGIN_DISABLED', 403, `禁用账号尝试登录：${user.username}`, user, user.id)
        sendError(res, 403, 'ACCOUNT_DISABLED', '该账号已被管理员停用。')
        return
      }
      const session = issueSession(res, user)
      audit('LOGIN', 200, `登录成功：${user.username}`, user, user.id)
      sendJson(res, 200, { user: toPublicUser(user), expiresAt: session.expires_at })
      return
    }

    // 3. Logout.
    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      const token = parseCookies(req.headers?.cookie).get(SESSION_COOKIE_NAME)
      const current = getSession(req)
      if (token) stmtDeleteSession.run(hashToken(token))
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
        expiresAt: current.session.expires_at,
      })
      return
    }

    // Require valid authenticated session for all routes below.
    const current = getSession(req)
    if (!current) {
      auditUnauthenticated(pathname)
      sendError(res, 401, 'UNAUTHENTICATED', '未登录或会话已过期，请先登录。')
      return
    }

    // 5. Self cloud progress sync.
    if (isMePath && req.method === 'GET') {
      sendJson(res, 200, {
        userId: current.user.id,
        progress: parseRowProgress(current.user),
        updatedAt: current.user.progress_updated_at,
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
      const existing = parseRowProgress(current.user)
      const levelSet = new Set([...existing.completedLevels, ...incoming.completedLevels])
      const mergedShards: Record<number, number> = { ...existing.bestShards }
      for (const [k, v] of Object.entries(incoming.bestShards)) {
        const id = Number(k)
        mergedShards[id] = Math.max(mergedShards[id] ?? 0, v)
      }
      const merged: StoredProgress = {
        completedLevels: [...levelSet].sort((a, b) => a - b),
        bestShards: mergedShards,
      }
      const updatedAt = Date.now()
      stmtUpsertProgress.run(
        current.user.id,
        JSON.stringify(merged.completedLevels),
        JSON.stringify(merged.bestShards),
        updatedAt,
      )
      stmtTouchUserProgress.run(updatedAt, current.user.id)
      audit('PROGRESS_SYNC', 200, `同步进度（已通 ${merged.completedLevels.length}/30）`, current.user, current.user.id)
      sendJson(res, 200, {
        userId: current.user.id,
        progress: merged,
        updatedAt,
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
      const targetUser = stmtSelectUserById.get(targetId) as unknown as UserRow | undefined
      if (!targetUser) {
        sendError(res, 404, 'NOT_FOUND', '用户不存在。')
        return
      }
      sendJson(res, 200, {
        userId: targetUser.id,
        username: targetUser.username,
        progress: parseRowProgress(targetUser),
        updatedAt: targetUser.progress_updated_at,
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
        const now = Date.now()
        sweepExpiredSessions(now)
        const counts = stmtCountOverview.get(now) as unknown as {
          user_count: number
          disabled_count: number
          active_session_count: number
          audit_count: number
        }
        sendJson(res, 200, {
          userCount: counts.user_count,
          disabledCount: counts.disabled_count,
          activeSessionCount: counts.active_session_count,
          auditCount: counts.audit_count,
        })
        return
      }

      if (pathname === '/api/admin/users' && req.method === 'GET') {
        const q = sanitizeQuery(parsedUrl.searchParams.get('q'))
        const likePattern = `%${escapeLike(q)}%`
        const rows = stmtListUsers.all(q, likePattern, likePattern) as unknown as UserRow[]
        sendJson(res, 200, { users: rows.map(toPublicUser), query: q })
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
        const target = stmtSelectUserById.get(targetId) as unknown as UserRow | undefined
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
        stmtUpdateUserDisabled.run(body.disabled ? 1 : 0, target.id)
        if (body.disabled) stmtDeleteUserSessions.run(target.id)
        const updated = stmtSelectUserById.get(target.id) as unknown as UserRow
        audit(
          body.disabled ? 'USER_DISABLED' : 'USER_ENABLED',
          200,
          `${body.disabled ? '停用' : '启用'}账号：${updated.username}`,
          current.user,
          updated.id,
        )
        sendJson(res, 200, { user: toPublicUser(updated) })
        return
      }

      if (pathname === '/api/admin/audit-logs' && req.method === 'GET') {
        const q = sanitizeQuery(parsedUrl.searchParams.get('q'))
        const likePattern = `%${escapeLike(q)}%`
        const rawLimit = Number(parsedUrl.searchParams.get('limit') || 30)
        const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(100, rawLimit)) : 30
        const rows = stmtListAudit.all(q, likePattern, likePattern, likePattern, limit) as unknown as AuditLogRow[]
        sendJson(res, 200, { logs: rows.map(toAuditLogEntry), query: q })
        return
      }

      sendError(res, 404, 'NOT_FOUND', '管理接口不存在。')
      return
    }

    sendError(res, 405, 'METHOD_NOT_ALLOWED', '请求方式不受支持。')
  }

  function close(): void {
    if (closed) return
    closed = true
    db.close()
  }

  return { middleware, getSession, audit, close }
}
