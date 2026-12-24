import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createAiRedrawMiddleware } from '../backend/aiRedrawProxy.ts'
import { createAuthService } from '../backend/authService.ts'
import { createGameRequestHandler } from '../backend/serveGame.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function checkEnvPresence() {
  const envFile = path.join(root, '.env.local')
  if (!existsSync(envFile)) {
    console.log('ENV  .env.local: 未找到（可选）')
    return
  }
  const text = readFileSync(envFile, 'utf8')
  const hasKey = (name) => new RegExp(`^${name}=\\S+`, 'm').test(text)
  console.log(
    `ENV  .env.local: BTW_ADMIN_USERNAME=${hasKey('BTW_ADMIN_USERNAME') ? '已配置' : '缺失'} | BTW_ADMIN_PASSWORD=${hasKey('BTW_ADMIN_PASSWORD') ? '已配置' : '缺失'} | GRSAI_API_KEY=${hasKey('GRSAI_API_KEY') ? '已配置' : '未配置'}`,
  )
}

function cookiePair(res) {
  return (res.headers.get('set-cookie') || '').split(';')[0] || ''
}

checkEnvPresence()
console.log(`DIST dist/index.html: ${existsSync(path.join(root, 'dist', 'index.html')) ? '已构建' : '未构建（请先 npm run build）'}`)

const dir = mkdtempSync(path.join(tmpdir(), 'btw-demo-check-'))
const auth = createAuthService({
  BTW_AUTH_DB_FILE: path.join(dir, 'auth.db'),
  BTW_ADMIN_USERNAME: 'demo_admin',
  BTW_ADMIN_PASSWORD: 'DemoAdminPassword!9',
})
const redraw = createAiRedrawMiddleware(
  { GRSAI_API_KEY: 'demo-placeholder-key', AI_REDRAW_REDEEM_CODES: 'DEMO50:50' },
  fetch,
  { isAuthenticated: (req) => auth.getSession(req) !== null },
)
const { handler, dispose } = createGameRequestHandler({ auth, redraw, log: () => {} })
const server = createServer(handler)
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const addr = server.address()
const base = `http://127.0.0.1:${addr.port}`

try {
  const health = await fetch(`${base}/health`)
  console.log(`1. GET /health => ${health.status} | CSP=${Boolean(health.headers.get('content-security-policy'))}`)

  const unauthProgress = await fetch(`${base}/api/me/progress`)
  console.log(`2. 未登录 GET /api/me/progress => ${unauthProgress.status} ${(await unauthProgress.json()).error.code}`)

  const unauthRedraw = await fetch(`${base}/api/pixel-redraw`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ referenceImage: 'iVBORw0KGgo=' }),
  })
  console.log(`3. 未登录 POST /api/pixel-redraw => ${unauthRedraw.status} ${(await unauthRedraw.json()).error.code}`)

  const regA = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'AlicePassword!1', phone: '13812345678', role: 'admin' }),
  })
  const aliceCk = cookiePair(regA)
  const alice = await regA.json()
  console.log(`4. 注册 alice(夹带 role=admin) => ${regA.status} role=${alice.user.role} phoneMasked=${alice.user.phoneMasked}`)

  const regB = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'bob_01', password: 'BobPassword!1' }),
  })
  const bob = await regB.json()

  const idor = await fetch(`${base}/api/users/${bob.user.id}/progress`, { headers: { Cookie: aliceCk } })
  console.log(`5. 越权 GET /api/users/${bob.user.id}/progress => ${idor.status} ${(await idor.json()).error.code}`)

  const sync1 = await fetch(`${base}/api/me/progress`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: aliceCk },
    body: JSON.stringify({ progress: { completedLevels: [1, 2], bestShards: { 1: 3 } } }),
  })
  const sync2 = await fetch(`${base}/api/me/progress`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: aliceCk },
    body: JSON.stringify({ progress: { completedLevels: [1, 2], bestShards: { 1: 1 } } }),
  })
  console.log(`6. 重复提交进度幂等 => ${JSON.stringify((await sync1.json()).progress) === JSON.stringify((await sync2.json()).progress)}`)

  const adminLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'demo_admin', password: 'DemoAdminPassword!9' }),
  })
  const adminCk = cookiePair(adminLogin)
  const sqli = await fetch(`${base}/api/admin/users?q=${encodeURIComponent("' OR 1=1 --")}`, { headers: { Cookie: adminCk } })
  const like = await fetch(`${base}/api/admin/users?q=${encodeURIComponent('%')}`, { headers: { Cookie: adminCk } })
  console.log(`7. SQL 注入探测 => count=${(await sqli.json()).users.length} | LIKE '%' => count=${(await like.json()).users.length}`)

  const logs = await fetch(`${base}/api/admin/audit-logs?q=IDOR_BLOCKED`, { headers: { Cookie: adminCk } })
  console.log(`8. 审计日志 IDOR_BLOCKED => count=${(await logs.json()).logs.length}`)

  const dis = await fetch(`${base}/api/admin/users/${alice.user.id}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCk },
    body: JSON.stringify({ disabled: true }),
  })
  const afterDis = await fetch(`${base}/api/me/progress`, { headers: { Cookie: aliceCk } })
  console.log(`9. 停用 alice => ${dis.status} | 再次访问 => ${afterDis.status} ${(await afterDis.json()).error.code}`)
} finally {
  dispose()
  await new Promise((resolve) => server.close(resolve))
  rmSync(dir, { recursive: true, force: true })
}
