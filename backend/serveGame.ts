import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { basename, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createAiRedrawMiddleware } from './aiRedrawProxy.ts'
import { createAuthService } from './authService.ts'

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'",
}

const defaultDist = fileURLToPath(new URL('../dist/', import.meta.url))
const mimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.zip': 'application/zip',
}

function applySecurityHeaders(res: ServerResponse): void {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(key, value)
  }
}

function sendApiError(res: ServerResponse, status: number, code: string, message: string): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify({ error: { code, message } }))
}

export async function serveStaticAsset(req: IncomingMessage, res: ServerResponse, distDir = defaultDist): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }

  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname)
  } catch {
    sendApiError(res, 400, 'BAD_REQUEST', 'Invalid request path.')
    return
  }
  if (pathname.startsWith('/api/')) {
    sendApiError(res, 404, 'NOT_FOUND', 'API endpoint not found.')
    return
  }
  const file = resolve(distDir, pathname === '/' ? 'index.html' : `.${pathname}`)
  const fileFromDist = relative(distDir, file)
  const mime = mimeTypes[extname(file)]
  if (!mime || isAbsolute(fileFromDist) || fileFromDist === '..' || fileFromDist.startsWith(`..${sep}`)) {
    res.writeHead(404).end()
    return
  }

  const info = await stat(file).catch(() => undefined)
  if (!info?.isFile()) {
    res.writeHead(404).end()
    return
  }
  if (info.size === 0) {
    res.writeHead(200, { 'Content-Type': mime, 'Content-Length': 0, 'Accept-Ranges': 'bytes' }).end()
    return
  }

  let start = 0
  let end = info.size - 1
  let partial = false
  const rangeHeader = req.headers.range
  if (typeof rangeHeader === 'string') {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim())
    const first = match?.[1] ?? ''
    const second = match?.[2] ?? ''
    if (!match || (first === '' && second === '')) {
      res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end()
      return
    }
    if (first === '') {
      const suffixLength = Number(second)
      if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
        res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end()
        return
      }
      start = Math.max(0, info.size - suffixLength)
      end = info.size - 1
    } else {
      start = Number(first)
      end = second === '' ? info.size - 1 : Number(second)
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
        res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end()
        return
      }
      end = Math.min(end, info.size - 1)
    }
    if (start >= info.size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end()
      return
    }
    partial = true
  }

  const headers: Record<string, string | number> = {
    'Content-Type': mime,
    'Content-Length': end - start + 1,
    'Accept-Ranges': 'bytes',
  }
  if (partial) headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`
  if (extname(file) === '.zip') headers['Content-Disposition'] = `attachment; filename="${basename(file)}"`
  res.writeHead(partial ? 206 : 200, headers)
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = createReadStream(file, { start, end })
  stream.on('error', () => res.destroy())
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}

export function createGameRequestHandler(options: {
  distDir?: string
  auth?: ReturnType<typeof createAuthService>
  redraw?: ReturnType<typeof createAiRedrawMiddleware>
  log?: (entry: Record<string, unknown>) => void
} = {}) {
  const distDir = options.distDir ?? defaultDist
  const auth = options.auth ?? createAuthService({
    ...process.env,
    BTW_AUTH_DB_FILE: process.env.BTW_AUTH_DB_FILE || process.env.BTW_AUTH_STORE_FILE || resolve(fileURLToPath(new URL('../', import.meta.url)), 'data/auth.db'),
  })
  const redraw = options.redraw ?? createAiRedrawMiddleware(process.env, fetch, {
    isAuthenticated: (req) => auth.getSession(req) !== null,
  })
  const log = options.log ?? ((entry) => console.log(JSON.stringify(entry)))

  const handler = (req: IncomingMessage, res: ServerResponse): void => {
    const requestId = randomUUID().slice(0, 12)
    const start = Date.now()
    const pathname = (req.url || '/').split('?')[0]
    applySecurityHeaders(res)
    res.setHeader('X-Request-Id', requestId)

    if (pathname.startsWith('/api/')) {
      res.once('finish', () => {
        log({
          ts: new Date().toISOString(),
          requestId,
          method: req.method,
          path: pathname,
          status: res.statusCode,
          durationMs: Date.now() - start,
        })
      })
    }

    if (pathname === '/health' && (req.method === 'GET' || req.method === 'HEAD')) {
      const body = JSON.stringify({
        ok: true,
        service: 'break-the-window-web',
        uptimeSec: Math.round(process.uptime()),
      })
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(body),
      })
      res.end(req.method === 'HEAD' ? undefined : body)
      return
    }

    void auth.middleware(req, res, () => {
      void redraw(req, res, () => {
        void serveStaticAsset(req, res, distDir).catch(() => {
          if (!res.headersSent) sendApiError(res, 400, 'BAD_REQUEST', 'Invalid request.')
        })
      }).catch(() => {
        if (!res.headersSent) sendApiError(res, 500, 'INTERNAL_ERROR', 'Internal server error.')
      })
    }).catch(() => {
      if (!res.headersSent) sendApiError(res, 500, 'INTERNAL_ERROR', 'Internal server error.')
    })
  }

  return {
    handler,
    dispose: () => {
      auth.close()
    },
  }
}

const isEntry = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url
if (isEntry) {
  await stat(resolve(defaultDist, 'index.html')).catch(() => {
    throw new Error('Run npm run build before starting the game server.')
  })
  const { handler, dispose } = createGameRequestHandler()
  const rawPort = process.env.PORT?.trim()
  const port = rawPort ? Number(rawPort) : 4173
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT value: ${rawPort}`)
  }
  const host = process.env.HOST || '127.0.0.1'
  const server = createServer(handler)
  server.once('close', dispose)
  server.listen(port, host, () => {
    console.log(JSON.stringify({
      ts: new Date().toISOString(),
      event: 'server_started',
      service: 'break-the-window-web',
      url: `http://${host}:${port}`,
    }))
  })
}
