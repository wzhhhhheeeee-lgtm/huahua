import { spawn, execFile, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, stat, unlink } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const backendDir = path.dirname(fileURLToPath(import.meta.url))
const framework = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319')
const sources = ['DesktopGame.cs', 'DesktopItems.cs', 'LayeredSurface.cs', 'Recycle.cs'].map(name => path.join(backendDir, 'desktop', name))

export async function buildDesktopGame(): Promise<string> {
  const hash = createHash('sha256')
  for (const source of sources) hash.update(await readFile(source))
  const dir = path.join(root, 'node_modules', '.cache', 'desktop-game', hash.digest('hex').slice(0, 16))
  const exe = path.join(dir, 'DesktopGame.exe')
  if (await stat(exe).catch(() => null)) return exe
  await mkdir(dir, { recursive: true })
  const pending = path.join(dir, randomUUID() + '.exe')
  try {
    await promisify(execFile)(path.join(framework, 'csc.exe'), [
      '/nologo', '/utf8output', '/codepage:65001', '/target:exe', '/platform:x64', '/optimize+',
      '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll', '/r:Microsoft.CSharp.dll', '/out:' + pending, ...sources,
    ], { windowsHide: true })
    await rename(pending, exe).catch(async error => {
      if (!await stat(exe).catch(() => null)) throw error
    })
  } finally {
    await unlink(pending).catch(() => {})
  }
  return exe
}

export function isLocalGameRequest(req: IncomingMessage): boolean {
  const host = req.headers.host || ''
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '') &&
    /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host) &&
    req.headers.origin === 'http://' + host && !req.headers.forwarded && !req.headers['x-forwarded-for'] &&
    req.headers['content-type'] === 'application/json'
}

export function frameCommand(value: Record<string, unknown>): string {
  const fields = ['x', 'y', 'width', 'height', 'scale', 'windowX', 'windowY', 'windowWidth', 'windowHeight']
  const frame = fields.map(k => value[k])
  if (!frame.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 32768) ||
      Number(frame[2]) < 100 || Number(frame[3]) < 80 || Number(frame[4]) < 0.25 || Number(frame[4]) > 8) throw new Error('窗口坐标无效')
  return 'frame ' + frame.join(' ') + (value.visible === false ? ' 0' : ' 1')
}

export function inputCommand(value: unknown): string {
  if (!value || typeof value !== 'object') throw new Error('桌面输入无效')
  const { sequence, focused, left, right, jump, reset, drop, carry = 0 } = value as Record<string, unknown>
  const counters = [sequence, jump, reset, drop, carry]
  if (!counters.every(n => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 2147483647) ||
      ![focused, left, right].every(flag => typeof flag === 'boolean')) throw new Error('桌面输入无效')
  return ['input', sequence, Number(focused), Number(left), Number(right), jump, reset, drop, carry].join(' ')
}

export function createDesktopMode() {
  let session: { id: string; child: ChildProcessWithoutNullStreams; phase: string; seen: number; ended: boolean } | null = null
  let starting = false
  const close = () => {
    const current = session
    session = null
    if (current && !current.ended) current.child.stdin.end('stop\n')
  }
  const timer = setInterval(() => {
    if (session && Date.now() - session.seen > 10000) close()
  }, 2000).unref()
  const middleware = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const pathname = req.url?.split('?')[0]
    if (pathname !== '/api/desktop-mode') return next()
    const send = (code: number, data: object) => {
      res.writeHead(code, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      }).end(JSON.stringify(data))
    }
    const sendError = (status: number, errorCode: string, message: string) =>
      send(status, { error: { code: errorCode, message } })
    if (req.method !== 'POST' || !isLocalGameRequest(req)) return sendError(403, 'FORBIDDEN', '请使用本机 localhost 游戏窗口。')
    if (process.platform !== 'win32') return sendError(409, 'PLATFORM_UNSUPPORTED', '窗外模式需要 Windows。')
    try {
      const parts: Buffer[] = []
      let length = 0
      for await (const piece of req) {
        const b = Buffer.from(piece)
        length += b.length
        if (length > 80_000) return sendError(413, 'PAYLOAD_TOO_LARGE', '角色图像过大。')
        parts.push(b)
      }
      const data = JSON.parse(Buffer.concat(parts).toString())
      if (data.action === 'start') {
        if (session?.ended) close()
        if (session || starting) return sendError(409, 'CONFLICT', '另一个窗口正在使用窗外模式。')
        const frame = frameCommand(data)
        if (typeof data.sprite !== 'string' || !/^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(data.sprite)) throw new Error()
        const png = Buffer.from(data.sprite, 'base64')
        if (png.length < 33 || png.readUInt32BE(16) !== 64 || png.readUInt32BE(20) !== 64) throw new Error()
        starting = true
        try {
          const exe = await buildDesktopGame()
          if (res.destroyed) return
          const id = randomUUID()
          const child = spawn(exe, [], { windowsHide: true, stdio: 'pipe' })
          const current = { id, child, phase: 'starting', seen: Date.now(), ended: false }
          session = current
          const clear = () => {
            current.ended = true
            if (!['no-space', 'single-screen', 'no-window', 'exit'].includes(current.phase)) current.phase = 'disconnected'
          }
          child.once('close', clear)
          child.once('error', clear)
          child.stdin.on('error', clear)
          child.stderr.on('data', chunk => console.warn('Desktop helper:', String(chunk).trim().slice(0, 250)))
          createInterface({ input: child.stdout }).on('line', line => {
            if (['inside', 'outside', 'returned', 'single-screen', 'no-space', 'no-window', 'exit'].includes(line)) current.phase = line
          })
          child.stdin.write('sprite ' + data.sprite + '\n' + frame + '\n')
          return send(200, { id })
        } finally { starting = false }
      }
      if (!session || data.id !== session.id) return sendError(410, 'SESSION_EXPIRED', '桌面连接已结束，可重新进入。')
      if (data.action === 'stop') { close(); return send(200, {}) }
      if (data.action !== 'frame' && data.action !== 'input') return sendError(400, 'BAD_REQUEST', '请求无效。')
      if (!session.ended) {
        const commands = [inputCommand(data.input)]
        if (data.action === 'frame') commands.unshift(frameCommand(data))
        session.child.stdin.write(commands.join('\n') + '\n')
      }
      session.seen = Date.now()
      send(200, { phase: session.phase })
    } catch (error) {
      console.error('Desktop mode:', error instanceof Error ? error.message : 'invalid request')
      sendError(400, 'BAD_REQUEST', '窗外模式启动失败，请检查本地启动器和 .NET Framework 4.x。')
    }
  }
  return { middleware, dispose: () => { clearInterval(timer); close() } }
}
