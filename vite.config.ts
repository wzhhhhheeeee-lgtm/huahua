import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { createAiRedrawMiddleware, type AiRedrawEnv } from './backend/aiRedrawProxy.ts'
import { createAuthService, type AuthEnv } from './backend/authService.ts'
import { buildExtensionZipBuffer } from './backend/extensionZip.ts'

const rootDir = path.dirname(fileURLToPath(import.meta.url))
const frontendDir = path.join(rootDir, 'frontend')
const extensionDir = path.join(rootDir, 'extension')
const zipFilename = 'btw-window-extension.zip'

function extensionDownloadPlugin(): Plugin {
  const serveZip = (
    req: { url?: string },
    res: { statusCode: number; setHeader: (name: string, value: string) => void; end: (data: Buffer) => void },
    next: () => void,
  ): void => {
    const cleanUrl = req.url?.split('?')[0] ?? ''
    if (cleanUrl !== `/${zipFilename}` && !cleanUrl.endsWith(`/${zipFilename}`)) {
      next()
      return
    }
    const zipBuffer = buildExtensionZipBuffer(extensionDir)
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/zip')
    res.setHeader('Content-Disposition', `attachment; filename="${zipFilename}"`)
    res.setHeader('Content-Length', String(zipBuffer.length))
    res.end(zipBuffer)
  }

  return {
    name: 'btw-extension-zip',
    configureServer(server) {
      server.middlewares.use(serveZip)
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveZip)
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: zipFilename,
        source: buildExtensionZipBuffer(extensionDir),
      })
    },
  }
}

function sendPluginError(res: { headersSent?: boolean; statusCode: number; setHeader: (name: string, value: string) => void; end: (data: string) => void }): void {
  if (res.headersSent) return
  res.statusCode = 500
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error.' } }))
}

function createBackendPlugins(authEnv: AuthEnv, redrawEnv: AiRedrawEnv): Plugin[] {
  const auth = createAuthService(authEnv)
  const redraw = createAiRedrawMiddleware(redrawEnv, fetch, {
    isAuthenticated: (req) => auth.getSession(req) !== null,
  })
  const handleAuth = (
    req: Parameters<typeof auth.middleware>[0],
    res: Parameters<typeof auth.middleware>[1],
    next: () => void,
  ) => {
    void auth.middleware(req, res, next).catch(() => sendPluginError(res))
  }
  const handleRedraw = (
    req: Parameters<typeof redraw>[0],
    res: Parameters<typeof redraw>[1],
    next: () => void,
  ) => {
    void redraw(req, res, next).catch(() => sendPluginError(res))
  }
  return [
    {
      name: 'btw-auth',
      configureServer(server) {
        server.middlewares.use(handleAuth)
        server.httpServer?.once('close', auth.close)
      },
      configurePreviewServer(server) {
        server.middlewares.use(handleAuth)
        server.httpServer?.once('close', auth.close)
      },
    },
    {
      name: 'btw-ai-redraw-proxy',
      configureServer(server) {
        server.middlewares.use(handleRedraw)
      },
      configurePreviewServer(server) {
        server.middlewares.use(handleRedraw)
      },
    },
  ]
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, rootDir, ['GRSAI_', 'AI_REDRAW_']) as AiRedrawEnv
  const loadedAuth = loadEnv(mode, rootDir, 'BTW_')
  const authEnv: AuthEnv = {
    ...loadedAuth,
    BTW_AUTH_DB_FILE: loadedAuth.BTW_AUTH_DB_FILE || loadedAuth.BTW_AUTH_STORE_FILE || path.join(rootDir, 'data/auth.db'),
  }
  return {
    root: frontendDir,
    envDir: rootDir,
    plugins: [vue(), extensionDownloadPlugin(), ...createBackendPlugins(authEnv, env)],
    build: {
      outDir: path.join(rootDir, 'dist'),
      emptyOutDir: true,
    },
    define: {
      __BTW_EXTENSION_DIR__: JSON.stringify(command === 'serve' ? extensionDir : ''),
    },
  }
})
