import { spawn } from 'node:child_process'
import { copyFile, cp, mkdir, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const release = path.join(root, 'release', 'BreakTheWindow-Windows')
const dist = path.join(root, 'dist')
const publicDownloads = path.join(root, 'frontend', 'public', 'downloads')
const zipPath = path.join(publicDownloads, 'BreakTheWindow-Windows.zip')

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', windowsHide: true })
    child.once('error', reject)
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`${command} 退出码 ${code}`)))
  })
}

async function main() {
  await stat(path.join(dist, 'index.html')).catch(() => {
    throw new Error('请先运行 npm run build，再打包 Windows 本地版。')
  })
  if (path.basename(process.execPath).toLowerCase() !== 'node.exe') {
    throw new Error('打包需要 Windows 版 node.exe 运行环境。')
  }

  await rm(release, { recursive: true, force: true })
  await mkdir(release, { recursive: true })
  await cp(dist, path.join(release, 'dist'), {
    recursive: true,
    filter: (source) => !path.resolve(source).startsWith(path.join(dist, 'downloads') + path.sep),
  })
  await cp(path.join(root, 'backend', 'desktop'), path.join(release, 'backend', 'desktop'), { recursive: true })
  await cp(path.join(root, 'backend', 'db'), path.join(release, 'backend', 'db'), { recursive: true })
  await cp(path.join(root, 'extension'), path.join(release, 'extension'), { recursive: true })
  await mkdir(path.join(release, 'backend'), { recursive: true })
  for (const script of ['serveGame.ts', 'authService.ts', 'desktopMode.ts', 'aiRedrawProxy.ts']) {
    await copyFile(path.join(root, 'backend', script), path.join(release, 'backend', script))
  }
  await copyFile(process.execPath, path.join(release, 'node.exe'))
  await copyFile(path.join(root, 'scripts', 'portable', 'launch.mjs'), path.join(release, 'launch.mjs'))
  await copyFile(path.join(root, 'scripts', 'portable', '启动游戏.cmd'), path.join(release, '启动游戏.cmd'))
  await copyFile(path.join(root, 'scripts', 'portable', 'README-本地版.txt'), path.join(release, 'README-本地版.txt'))
  await writeFile(path.join(release, 'package.json'), JSON.stringify({
    name: 'break-the-window-local',
    private: true,
    type: 'module',
  }, null, 2) + '\n')

  await mkdir(publicDownloads, { recursive: true })
  await rm(zipPath, { force: true })
  await run('tar.exe', ['-a', '-c', '-f', zipPath, '-C', release, '.'])
  const info = await stat(zipPath)
  await mkdir(path.join(dist, 'downloads'), { recursive: true })
  await copyFile(zipPath, path.join(dist, 'downloads', path.basename(zipPath)))
  console.log(`Windows 本地版已生成：${zipPath}`)
  console.log(`压缩包大小：${(info.size / 1024 / 1024).toFixed(1)} MB`)
  console.log(`解压后目录：${release}`)
}

await main().catch((cause) => {
  console.error(cause instanceof Error ? cause.message : String(cause))
  process.exit(1)
})
