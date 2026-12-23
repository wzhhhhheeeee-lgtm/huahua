import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const nodeExe = path.join(root, 'node.exe')
const serverScript = path.join(root, 'backend', 'serveGame.ts')
const extensionDir = path.join(root, 'extension')
const profileDir = path.join(os.tmpdir(), `btw-local-${process.pid}`)

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

function serverReady(url) {
  return new Promise((resolve) => {
    const request = http.get(url, (response) => {
      response.resume()
      resolve(Boolean(response.statusCode && response.statusCode < 500))
    })
    request.on('error', () => resolve(false))
    request.setTimeout(800, () => {
      request.destroy()
      resolve(false)
    })
  })
}

async function waitForServer(url, timeoutMs = 20000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await serverReady(url)) return true
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

function findBrowser() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files'
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const local = process.env.LOCALAPPDATA || ''
  return [
    path.join(pf86, 'Microsoft\\Edge\\Application\\msedge.exe'),
    path.join(pf, 'Microsoft\\Edge\\Application\\msedge.exe'),
    path.join(pf, 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(pf86, 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(local, 'Google\\Chrome\\Application\\chrome.exe'),
  ].find((candidate) => fs.existsSync(candidate))
}

async function main() {
  if (!fs.existsSync(nodeExe)) throw new Error('缺少 node.exe，请重新解压完整压缩包。')
  if (!fs.existsSync(serverScript)) throw new Error('缺少 backend/serveGame.ts，请重新解压完整压缩包。')
  if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) throw new Error('缺少 dist/index.html，请重新解压完整压缩包。')

  const port = await freePort()
  const url = `http://127.0.0.1:${port}/`
  console.log(`正在启动滑滑窗本地服务：${url}`)
  const server = spawn(nodeExe, [serverScript], {
    cwd: root,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port) },
    stdio: 'inherit',
    windowsHide: false,
  })
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    try { server.kill() } catch { /* already closed */ }
    fs.rmSync(profileDir, { recursive: true, force: true })
  }
  process.once('SIGINT', () => { stop(); process.exit(0) })
  process.once('SIGTERM', () => { stop(); process.exit(0) })
  server.once('exit', (code) => {
    if (!stopped && code !== 0) {
      console.error(`本地服务启动失败（退出码 ${code}）。`)
      process.exit(code || 1)
    }
  })

  const ready = await waitForServer(url)
  if (!ready) {
    stop()
    throw new Error('本地服务启动超时。请检查系统是否允许本地端口监听，并确认 .NET Framework 4.x 可用。')
  }

  const browser = findBrowser()
  if (!browser) {
    stop()
    throw new Error('未找到 Edge 或 Chrome。请安装 Edge/Chrome 后重新运行。')
  }

  fs.mkdirSync(profileDir, { recursive: true })
  console.log('正在打开游戏…（关闭浏览器窗口即可退出本地服务）')
  const child = spawn(browser, [
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    `--load-extension=${extensionDir}`,
    '--disable-extensions-except',
    extensionDir,
    url,
  ], { stdio: 'ignore' })
  child.once('error', (cause) => {
    stop()
    console.error(`浏览器启动失败：${cause.message}`)
    process.exit(1)
  })
  child.once('exit', () => {
    stop()
    console.log('游戏窗口已关闭，本地服务已停止。')
    process.exit(0)
  })
}

void main().catch((cause) => {
  console.error(cause instanceof Error ? cause.message : String(cause))
  process.exit(1)
})
