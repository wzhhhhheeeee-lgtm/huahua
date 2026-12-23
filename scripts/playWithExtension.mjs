import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const targetUrl = 'http://localhost:5173/'

function checkServerReady(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume()
      resolve(res.statusCode !== undefined && res.statusCode < 500)
    })
    req.on('error', () => resolve(false))
    req.setTimeout(800, () => {
      req.destroy()
      resolve(false)
    })
  })
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await checkServerReady(url)) return true
    await new Promise((r) => setTimeout(r, 250))
  }
  return false
}

function findChromiumBrowser() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files'
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const localApp = process.env.LOCALAPPDATA || ''
  const candidates = [
    path.join(pf86, 'Microsoft\\Edge\\Application\\msedge.exe'),
    path.join(pf, 'Microsoft\\Edge\\Application\\msedge.exe'),
    path.join(pf, 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(pf86, 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(localApp, 'Google\\Chrome\\Application\\chrome.exe'),
  ]
  return candidates.find((p) => fs.existsSync(p)) ?? null
}

async function main() {

  let serverProc = null
  const alreadyRunning = await checkServerReady(targetUrl)
  if (!alreadyRunning) {
    console.log('正在启动本地游戏开发服务器 (http://localhost:5173)...')
    const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js')
    serverProc = spawn(process.execPath, [viteBin, '--port', '5173', '--strictPort'], {
      cwd: rootDir,
      stdio: 'inherit',
    })
    const ok = await waitForServer(targetUrl)
    if (!ok) {
      console.error('开发服务器启动超时，请检查 5173 端口是否被其他程序占用。')
      serverProc.kill()
      process.exit(1)
    }
  }

  const browserExe = findChromiumBrowser()
  if (!browserExe) {
    console.error(`未自动检测到 Edge/Chrome，请手动打开 ${targetUrl}`)
    if (!serverProc) process.exit(1)
    return
  }

  const profileDir = path.join(os.tmpdir(), 'btw-extension-browser-profile')
  fs.mkdirSync(profileDir, { recursive: true })

  const extensionDir = path.join(rootDir, 'extension')
  console.log(`正在使用 ${path.basename(browserExe)} 打开游戏...`)
  const browserProc = spawn(
    browserExe,
    [
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      `--load-extension=${extensionDir}`,
      '--disable-extensions-except',
      extensionDir,
      targetUrl,
    ],
    {
      detached: !serverProc,
      stdio: 'ignore',
    },
  )

  if (serverProc) {
    const launchedAt = Date.now()
    const cleanup = () => {
      serverProc.kill()
      process.exit(0)
    }
    process.on('SIGINT', cleanup)
    process.on('SIGTERM', cleanup)
    browserProc.on('exit', () => {
      if (Date.now() - launchedAt < 3000) {
        console.log('已将游戏打开到浏览器窗口中，按 Ctrl+C 可结束开发服务器。')
        return
      }
      console.log('浏览器窗口已关闭，正在停止本地服务器...')
      serverProc.kill()
      process.exit(0)
    })
  } else {
    browserProc.unref()
  }
}

void main()
