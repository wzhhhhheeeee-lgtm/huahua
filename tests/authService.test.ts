import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, it } from 'node:test'
import { createAuthService, hashPassword, maskPhone, verifyPassword } from '../backend/authService.ts'

async function startAuthServer(env: Parameters<typeof createAuthService>[0]) {
  const auth = createAuthService(env)
  const server = createServer((req, res) => {
    void auth.middleware(req, res, () => {
      res.writeHead(404).end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address() as { port: number }
  return {
    base: `http://127.0.0.1:${addr.port}`,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      auth.close()
    },
  }
}

function cookiePair(res: Response): string {
  const raw = res.headers.get('set-cookie') ?? ''
  return raw.split(';')[0] ?? ''
}

describe('Auth & RBAC service', () => {
  it('hashes passwords with random scrypt salts and masks phone numbers', () => {
    const h1 = hashPassword('StrongPass!1')
    const h2 = hashPassword('StrongPass!1')
    assert.notEqual(h1, h2)
    assert.equal(verifyPassword('StrongPass!1', h1), true)
    assert.equal(verifyPassword('WrongPass!1', h1), false)
    assert.equal(h1.includes('StrongPass!1'), false)
    assert.equal(maskPhone('13812345678'), '138****5678')
    assert.equal(maskPhone('bad'), null)
  })

  it('enforces auth, player/admin RBAC, IDOR blocking, safe query filtering, session revocation, and zero secret leaks', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'btw-auth-'))
    const dbFile = path.join(dir, 'auth.db')
    const srv = await startAuthServer({
      BTW_AUTH_DB_FILE: dbFile,
      BTW_ADMIN_USERNAME: 'admin01',
      BTW_ADMIN_PASSWORD: 'AdminPassword!99',
    })

    try {
      // Unauthenticated requests are rejected with 401.
      assert.equal((await fetch(`${srv.base}/api/auth/me`)).status, 401)
      assert.equal((await fetch(`${srv.base}/api/me/progress`)).status, 401)
      assert.equal((await fetch(`${srv.base}/api/admin/users`)).status, 401)

      // Cross-origin POST rejected.
      const crossOrigin = await fetch(`${srv.base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
        body: JSON.stringify({ username: 'admin01', password: 'AdminPassword!99' }),
      })
      assert.equal(crossOrigin.status, 403)

      // Register Alice attempting privilege escalation (role: 'admin' must be ignored).
      const regA = await fetch(`${srv.base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'alice',
          password: 'AlicePassword!1',
          phone: '13812345678',
          role: 'admin',
        }),
      })
      assert.equal(regA.status, 201)
      assert.match(regA.headers.get('set-cookie') ?? '', /HttpOnly/i)
      const aliceCookie = cookiePair(regA)
      const aliceBody = await regA.json() as { user: { id: string; role: string; phoneMasked: string } }
      assert.equal(aliceBody.user.role, 'player')
      assert.equal(aliceBody.user.phoneMasked, '138****5678')

      // Register Bob.
      const regB = await fetch(`${srv.base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'bob_player', password: 'BobPassword!1' }),
      })
      assert.equal(regB.status, 201)
      const bobBody = await regB.json() as { user: { id: string } }

      // Persisted SQLite database must contain normalized tables and no plaintext passwords.
      const inspectDb = new DatabaseSync(dbFile, { readOnly: true })
      try {
        const tables = (inspectDb.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{ name: string }>)
          .map((row) => row.name)
        assert.ok(tables.includes('users'))
        assert.ok(tables.includes('user_progress'))
        assert.ok(tables.includes('sessions'))
        assert.ok(tables.includes('audit_logs'))
        const aliceRow = inspectDb.prepare('SELECT password_hash FROM users WHERE username_lower = ?').get('alice') as { password_hash: string } | undefined
        assert.ok(aliceRow?.password_hash.startsWith('scrypt$'))
      } finally {
        inspectDb.close()
      }
      const rawStore = readFileSync(dbFile)
      assert.equal(rawStore.includes(Buffer.from('AlicePassword!1')), false)
      assert.equal(rawStore.includes(Buffer.from('AdminPassword!99')), false)

      // Alice syncs her own progress.
      const syncA = await fetch(`${srv.base}/api/me/progress`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
        body: JSON.stringify({ progress: { completedLevels: [1, 2, 99], bestShards: { 1: 3, 2: 20 } } }),
      })
      assert.equal(syncA.status, 200)
      const syncData = await syncA.json() as { progress: { completedLevels: number[]; bestShards: Record<string, number> } }
      assert.deepEqual(syncData.progress, { completedLevels: [1, 2], bestShards: { 1: 3, 2: 16 } })

      // IDOR: Alice tries to read Bob's progress by tampering user ID -> 403!
      const idor = await fetch(`${srv.base}/api/users/${bobBody.user.id}/progress`, {
        headers: { Cookie: aliceCookie },
      })
      assert.equal(idor.status, 403)
      assert.equal((await idor.json() as { error: { code: string } }).error.code, 'FORBIDDEN')

      // Alice tries to access admin endpoints -> 403!
      assert.equal((await fetch(`${srv.base}/api/admin/users`, { headers: { Cookie: aliceCookie } })).status, 403)
      assert.equal((await fetch(`${srv.base}/api/admin/overview`, { headers: { Cookie: aliceCookie } })).status, 403)

      // Admin logs in.
      const adminLogin = await fetch(`${srv.base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin01', password: 'AdminPassword!99' }),
      })
      assert.equal(adminLogin.status, 200)
      const adminCookie = cookiePair(adminLogin)

      // Injection probe on admin search returns empty list safely with no leak or crash.
      const sqli = await fetch(`${srv.base}/api/admin/users?q=${encodeURIComponent("' OR 1=1 --")}`, {
        headers: { Cookie: adminCookie },
      })
      assert.equal(sqli.status, 200)
      const sqliJson = await sqli.json() as { users: unknown[] }
      assert.equal(sqliJson.users.length, 0)

      // Regex and SQL LIKE metacharacters treated literally.
      const regexProbe = await fetch(`${srv.base}/api/admin/users?q=${encodeURIComponent('.*')}`, {
        headers: { Cookie: adminCookie },
      })
      assert.equal((await regexProbe.json() as { users: unknown[] }).users.length, 0)
      const likeProbe = await fetch(`${srv.base}/api/admin/users?q=${encodeURIComponent('%')}`, {
        headers: { Cookie: adminCookie },
      })
      assert.equal((await likeProbe.json() as { users: unknown[] }).users.length, 0)

      // Admin sees masked phone and no passwordHash in user list.
      const listRes = await fetch(`${srv.base}/api/admin/users?q=alice`, {
        headers: { Cookie: adminCookie },
      })
      const listText = await listRes.text()
      assert.equal(listText.includes('passwordHash'), false)
      assert.equal(listText.includes('13812345678'), false)
      assert.equal(listText.includes('138****5678'), true)

      // Admin can inspect Alice's progress & audit logs (including IDOR_BLOCKED).
      assert.equal((await fetch(`${srv.base}/api/users/${aliceBody.user.id}/progress`, { headers: { Cookie: adminCookie } })).status, 200)
      const logsRes = await fetch(`${srv.base}/api/admin/audit-logs?q=IDOR_BLOCKED`, { headers: { Cookie: adminCookie } })
      const logsJson = await logsRes.json() as { logs: Array<{ action: string }> }
      assert.ok(logsJson.logs.some((l) => l.action === 'IDOR_BLOCKED'))

      // Disabling Alice immediately invalidates her active session.
      const disableRes = await fetch(`${srv.base}/api/admin/users/${aliceBody.user.id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ disabled: true }),
      })
      assert.equal(disableRes.status, 200)
      assert.equal((await fetch(`${srv.base}/api/auth/me`, { headers: { Cookie: aliceCookie } })).status, 401)

      // Logout revokes admin session immediately.
      assert.equal((await fetch(`${srv.base}/api/auth/logout`, { method: 'POST', headers: { Cookie: adminCookie } })).status, 200)
      assert.equal((await fetch(`${srv.base}/api/auth/me`, { headers: { Cookie: adminCookie } })).status, 401)
    } finally {
      await srv.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('returns 400 BAD_REQUEST for malformed JSON and bad percent-encoding instead of 500', async () => {
    const srv = await startAuthServer({})
    try {
      const badJson = await fetch(`${srv.base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{invalid-json',
      })
      assert.equal(badJson.status, 400)
      assert.equal((await badJson.json() as { error: { code: string } }).error.code, 'BAD_REQUEST')

      const reg = await fetch(`${srv.base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'charlie_1', password: 'ValidPassword!1' }),
      })
      const cookie = cookiePair(reg)
      const badUri = await fetch(`${srv.base}/api/users/%E0%A4%A/progress`, {
        headers: { Cookie: cookie },
      })
      assert.equal(badUri.status, 400)
      assert.equal((await badUri.json() as { error: { code: string } }).error.code, 'BAD_REQUEST')
    } finally {
      await srv.close()
    }
  })

  it('rejects expired sessions', async () => {
    const srv = await startAuthServer({ BTW_AUTH_SESSION_TTL_MS: '50' })
    try {
      const reg = await fetch(`${srv.base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'shortlived', password: 'ValidPassword!1' }),
      })
      const cookie = cookiePair(reg)
      assert.equal((await fetch(`${srv.base}/api/auth/me`, { headers: { Cookie: cookie } })).status, 200)
      await new Promise((r) => setTimeout(r, 90))
      assert.equal((await fetch(`${srv.base}/api/auth/me`, { headers: { Cookie: cookie } })).status, 401)
    } finally {
      await srv.close()
    }
  })
})
