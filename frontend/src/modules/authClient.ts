import type { CampaignProgress } from '../core/ProgressStore'

export type UserRole = 'player' | 'admin'

export interface AuthUser {
  id: string
  username: string
  role: UserRole
  phoneMasked: string | null
  disabled: boolean
  createdAt: number
  completedCount: number
}

export interface AuthSessionInfo {
  user: AuthUser
  expiresAt: number
}

export interface AdminOverview {
  userCount: number
  disabledCount: number
  activeSessionCount: number
  auditCount: number
}

export interface AuditLogItem {
  id: string
  ts: number
  action: string
  actorId: string | null
  actorRole: UserRole | null
  targetId: string | null
  detail: string
  status: number
}

export class AuthApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code = 'REQUEST_ERROR') {
    super(message)
    this.name = 'AuthApiError'
    this.status = status
    this.code = code
  }
}

export function isUnauthorizedError(error: unknown): boolean {
  return error instanceof AuthApiError && error.status === 401
}

async function authFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
    signal: AbortSignal.timeout(8000),
  })
  const data = await response.json().catch(() => null) as (T & { error?: { code?: string; message?: string } }) | null
  if (!response.ok || !data || data.error) {
    throw new AuthApiError(
      data?.error?.message || `请求失败（HTTP ${response.status}）`,
      response.status,
      data?.error?.code || 'REQUEST_ERROR',
    )
  }
  return data
}

export async function fetchCurrentSession(): Promise<AuthSessionInfo | null> {
  try {
    const response = await fetch('/api/auth/me', {
      credentials: 'same-origin',
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return null
    const data = await response.json() as { authenticated?: boolean; user?: AuthUser; expiresAt?: number }
    if (!data.authenticated || !data.user || typeof data.expiresAt !== 'number') return null
    return { user: data.user, expiresAt: data.expiresAt }
  } catch {
    return null
  }
}

export function loginAccount(username: string, password: string): Promise<AuthSessionInfo> {
  return authFetch<AuthSessionInfo>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: username.trim(), password }),
  })
}

export function registerAccount(username: string, password: string, phone?: string): Promise<AuthSessionInfo> {
  return authFetch<AuthSessionInfo>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: username.trim(),
      password,
      ...(phone?.trim() ? { phone: phone.trim() } : {}),
    }),
  })
}

export function logoutAccount(): Promise<{ ok: boolean }> {
  return authFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' })
}

export function fetchCloudProgress(): Promise<{ userId: string; progress: CampaignProgress; updatedAt: number | null }> {
  return authFetch('/api/me/progress')
}

export function saveCloudProgress(progress: CampaignProgress): Promise<{ userId: string; progress: CampaignProgress; updatedAt: number | null }> {
  return authFetch('/api/me/progress', {
    method: 'PUT',
    body: JSON.stringify({ progress }),
  })
}

export function fetchAdminOverview(): Promise<AdminOverview> {
  return authFetch<AdminOverview>('/api/admin/overview')
}

export function fetchAdminUsers(query = ''): Promise<{ users: AuthUser[]; query: string }> {
  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''
  return authFetch(`/api/admin/users${qs}`)
}

export function setAdminUserDisabled(userId: string, disabled: boolean): Promise<{ user: AuthUser }> {
  return authFetch(`/api/admin/users/${encodeURIComponent(userId)}/status`, {
    method: 'POST',
    body: JSON.stringify({ disabled }),
  })
}

export function fetchAdminAuditLogs(query = '', limit = 30): Promise<{ logs: AuditLogItem[]; query: string }> {
  const params = new URLSearchParams()
  if (query.trim()) params.set('q', query.trim())
  params.set('limit', String(limit))
  return authFetch(`/api/admin/audit-logs?${params.toString()}`)
}
