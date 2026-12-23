import { nextTick, onBeforeUnmount, ref } from 'vue'
import { getBrowserViewport, getBrowserZoom } from '../core/CoordinateMapper'
import { loadChibiImage } from '../renderer/ChibiImage'
import { paintCustomPreview } from '../renderer/CharacterPreview'
import { DEFAULT_HERO_CONFIG, resolveDefaultSprite } from '../renderer/PixelSprites'
import type { GameState } from '../core/GameState'

type Phase = 'idle' | 'starting' | 'error' | 'no-space' | 'inside' | 'outside' | 'returned'

export interface DesktopModeHooks {
  prepareWindow?: () => Promise<void>
  restoreWindow?: () => void
}

const leftKeys = ['KeyA', 'ArrowLeft']
const rightKeys = ['KeyD', 'ArrowRight']
const movementKeys = [...leftKeys, ...rightKeys]

async function request(body: object, keepalive = false) {
  const response = await fetch('/api/desktop-mode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(keepalive ? 2000 : 15000),
    keepalive,
  })
  const result = await response.json().catch(() => ({
    error: { code: 'CONNECTION_ERROR', message: '请通过本地启动器或 npm run dev 打开游戏。' },
  }))
  const errorMessage = typeof result.error === 'string' ? result.error : result.error?.message
  if (!response.ok || errorMessage) throw new Error(errorMessage || `请求失败（HTTP ${response.status}）`)
  return result
}

export function useDesktopMode(
  state: GameState,
  getCanvas: () => HTMLCanvasElement | null,
  hooks: DesktopModeHooks = {},
) {
  const phase = ref<Phase>('idle')
  const error = ref('')
  let session: string | null = null
  let pendingStop: Promise<unknown> | undefined
  let timer: number | undefined
  let generation = 0
  let sequence = 0
  let jump = 0
  let reset = 0
  let drop = 0
  let carry = 0
  const keys = new Set<string>()

  function input() {
    return {
      sequence: ++sequence, focused: document.hasFocus() && !document.hidden,
      left: leftKeys.some(key => keys.has(key)), right: rightKeys.some(key => keys.has(key)),
      jump, reset, drop, carry,
    }
  }

  function sendInput() {
    if (session) void request({ action: 'input', id: session, input: input() }).catch(() => {})
  }

  function clearKeys() {
    keys.clear()
    sendInput()
  }

  function keyDown(event: KeyboardEvent) {
    if (phase.value === 'idle' || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.code === 'Escape') {
      stop()
      return
    }
    if (!session) return
    const buttonHasFocus = event.target instanceof HTMLElement && event.target.closest('button')
    if (event.code === 'Space' && buttonHasFocus) return
    if (movementKeys.includes(event.code)) {
      event.preventDefault()
      if (!keys.has(event.code)) {
        keys.add(event.code)
        sendInput()
      }
    } else if (!event.repeat && ['Space', 'KeyR', 'KeyF'].includes(event.code)) {
      event.preventDefault()
      if (event.code === 'Space') jump++
      else if (event.code === 'KeyR') reset++
      else if (phase.value === 'outside') carry++
      sendInput()
    }
  }

  function keyUp(event: KeyboardEvent) {
    if (keys.delete(event.code)) sendInput()
  }

  function dropToDesktop() {
    if (phase.value !== 'inside') return
    drop++
    sendInput()
  }

  function frame() {
    const zoom = getBrowserZoom()
    const { screenX, screenY, width, height } = getBrowserViewport('main', getCanvas(), zoom)
    return {
      x: screenX, y: screenY, width, height, scale: window.devicePixelRatio / zoom,
      windowX: window.screenX, windowY: window.screenY,
      windowWidth: window.outerWidth, windowHeight: window.outerHeight,
      visible: !document.hidden,
    }
  }

  function releaseSession() {
    generation++
    window.clearTimeout(timer)
    const id = session
    session = null
    keys.clear()
    jump = reset = drop = carry = 0
    if (id) pendingStop = request({ action: 'stop', id }, true).catch(() => {})
  }

  function stop() {
    releaseSession()
    phase.value = 'idle'
    error.value = ''
    hooks.restoreWindow?.()
  }

  function fail(message: string) {
    releaseSession()
    error.value = message
    phase.value = 'error'
    hooks.restoreWindow?.()
  }

  async function poll(id: string) {
    try {
      const result = await request({ action: 'frame', id, ...frame(), input: input() })
      if (session !== id) return
      switch (result.phase) {
        case 'inside':
        case 'outside':
        case 'returned':
        case 'no-space':
          phase.value = result.phase
          break
        case 'exit':
          stop()
          return
        case 'single-screen':
          throw new Error('窗外模式目前支持 Windows 单屏，请切换为仅使用一个显示器。')
        case 'no-window':
          throw new Error('找不到游戏窗口，请让 Edge 或 Chrome 游戏窗保持在前台后重试。')
        case 'disconnected':
          throw new Error('桌面连接已断开，可重新进入。')
      }
      timer = window.setTimeout(() => void poll(id), 250)
    } catch (cause) {
      if (session !== id) return
      fail(cause instanceof Error ? cause.message : '桌面连接已结束。')
    }
  }

  async function start() {
    if (phase.value !== 'idle' && phase.value !== 'error') return
    phase.value = 'starting'
    error.value = ''
    const run = ++generation
    try {
      await nextTick()
      await pendingStop
      if (run !== generation) return
      await hooks.prepareWindow?.().catch(() => undefined)
      if (run !== generation) return
      const avatar = document.createElement('canvas')
      avatar.width = avatar.height = 64
      let sprite = state.customSprite ?? resolveDefaultSprite(state.defaultHero)
      if (sprite.imageUrl && !await loadChibiImage(sprite.imageUrl).decode().then(() => true, () => false)) {
        sprite = resolveDefaultSprite(DEFAULT_HERO_CONFIG)
        if (sprite.imageUrl) await loadChibiImage(sprite.imageUrl).decode()
      }
      if (run !== generation) return
      paintCustomPreview(avatar, sprite)
      const png = avatar.toDataURL('image/png').split(',')[1]
      const result = await request({ action: 'start', sprite: png, ...frame() })
      if (run !== generation) {
        void request({ action: 'stop', id: result.id }, true).catch(() => {})
        return
      }
      session = result.id as string
      void poll(session)
    } catch (cause) {
      if (run !== generation) return
      fail(cause instanceof Error ? cause.message : '窗外模式启动失败。')
    }
  }

  window.addEventListener('pagehide', stop)
  window.addEventListener('keydown', keyDown)
  window.addEventListener('keyup', keyUp)
  window.addEventListener('blur', clearKeys)
  window.addEventListener('focus', sendInput)
  document.addEventListener('visibilitychange', clearKeys)
  onBeforeUnmount(() => {
    window.removeEventListener('pagehide', stop)
    window.removeEventListener('keydown', keyDown)
    window.removeEventListener('keyup', keyUp)
    window.removeEventListener('blur', clearKeys)
    window.removeEventListener('focus', sendInput)
    document.removeEventListener('visibilitychange', clearKeys)
    stop()
  })
  return { phase, error, start, stop, dropToDesktop }
}
