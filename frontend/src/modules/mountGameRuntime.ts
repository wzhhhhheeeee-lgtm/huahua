import type { SoundEffects } from '../audio/SoundEffects'
import type { GameState } from '../core/GameState'
import { KeyboardInput } from '../input/KeyboardInput'
import { MouseInput } from '../input/MouseInput'
import type { GameWindow, Point, SnapGuide, WindowMode } from '../utils/types'
import { Canvas2D } from '../renderer/Canvas2D'
import { FullscreenDetect } from './FullscreenDetect'
import { LevelManager } from './LevelManager'
import { getWindowSizeLimits } from './VirtualWindow'
import { WindowManager } from './WindowManager'

interface RuntimeCallbacks {
  isHost: boolean
  ownWindowId: string
  initialMode: WindowMode
  state: GameState
  sound: SoundEffects
  canvasEl: HTMLCanvasElement
  mainWindowEl: HTMLElement
  getStageEl: () => HTMLElement | null
  getMode: () => WindowMode
  getMainRect: () => GameWindow
  getStageRect: () => GameWindow
  getToolWindows: () => GameWindow[]
  getVirtualScale: () => number
  isPaused: () => boolean
  isDesktopActive?: () => boolean
  isFullscreenOpen: () => boolean
  onModeChange: (mode: WindowMode) => void
  onStageRectChange: (rect: GameWindow) => void
  onUpdateWindow: (rect: GameWindow) => void
  onPhysicalAlignChange?: (align: Point) => void
  onSnapGuides: (guides: SnapGuide[]) => void
  onFullscreenChange: (open: boolean) => void
  onFullscreenCountdown: (seconds: number) => void
  onToast: (message: string) => void
  onShardCollected?: (levelId: number, collected: number) => void
  onPortalComplete?: (levelId: number, collected: number) => void
  onSyncUi: () => void
  onLevelChanged: () => void
}

export interface GameRuntimeHandle {
  windowManager: WindowManager
  levelManager: LevelManager
  fullscreenDetect: FullscreenDetect | null
  dispose: () => void
}

export function mountGameRuntime(cb: RuntimeCallbacks): GameRuntimeHandle {
  const stageEl = cb.getStageEl()
  let stageWidth = stageEl?.clientWidth
  let stageHeight = stageEl?.clientHeight
  const stageObserver = new ResizeObserver(([entry]) => {
    if (!entry) return
    stageWidth = Math.round(entry.contentRect.width)
    stageHeight = Math.round(entry.contentRect.height)
  })
  if (stageEl) stageObserver.observe(stageEl)

  const windowManager: WindowManager = new WindowManager(cb.state, cb.isHost, cb.ownWindowId, {
    initialMode: cb.initialMode,
    getCanvasElement: () => cb.canvasEl,
    getStageSize: (): { width: number; height: number } => {
      const zoom: number = cb.getMode() === 'physical' ? windowManager.getEffectiveZoom() : 1
      return {
        width: Math.round((stageWidth ?? window.innerWidth) * zoom),
        height: Math.round((stageHeight ?? window.innerHeight) * zoom),
      }
    },
    onModeChange: cb.onModeChange,
    onStageRectChange: cb.onStageRectChange,
    onPhysicalAlignChange: cb.onPhysicalAlignChange,
    onRemoteInput: (sourceId, input) => keyboardInput.applyRemoteInput(sourceId, input),
    onRemoteInputClear: (sourceId) => {
      if (sourceId) keyboardInput.clearRemoteSource(sourceId)
      else keyboardInput.clearRemoteInputs()
    },
    onToast: cb.onToast,
  })

  const keyboardInput = new KeyboardInput({
    isEnabled: () => !cb.isDesktopActive?.(),
    onToggleVirtual: () =>
      cb.isHost ? windowManager.toggleVirtualMode() : windowManager.requestVirtualMode('user_request'),
    onOpenTool: () => windowManager.openToolWindow(),
    onAlignNudge: (dx, dy) => {
      if (cb.isHost && cb.getMode() === 'physical') windowManager.nudgePhysicalAlign(dx, dy)
    },
    onAlignReset: () => {
      if (cb.isHost && cb.getMode() === 'physical') windowManager.resetPhysicalAlign()
    },
    onRemoteInput: cb.isHost ? undefined : (input) => windowManager.sendRemoteInput(input),
  })

  const levelManager = new LevelManager(cb.state, {
    onLevelChange: () => {
      windowManager.resetLevelWindows()
      cb.onLevelChanged()
    },
    onToast: cb.onToast,
    onKeyCollected: () => cb.sound.playKey(),
    onShardCollected: (collected) => {
      cb.sound.playShard()
      cb.onShardCollected?.(cb.state.currentLevelId, collected)
    },
    onPortalComplete: (completedId, collected) => {
      cb.sound.playPortal()
      cb.onPortalComplete?.(completedId, collected)
    },
  })

  const mouseInput = new MouseInput(cb.mainWindowEl, {
    isEnabled: () => cb.isHost && cb.getMode() === 'virtual',
    getWindow: cb.getMainRect,
    getHost: cb.getStageRect,
    getOtherWindows: cb.getToolWindows,
    getMinWidth: () => getWindowSizeLimits(cb.state, 'main').minWidth,
    getMinHeight: () => getWindowSizeLimits(cb.state, 'main').minHeight,
    getMaxWidth: () => getWindowSizeLimits(cb.state, 'main').maxWidth,
    getMaxHeight: () => getWindowSizeLimits(cb.state, 'main').maxHeight,
    getScale: cb.getVirtualScale,
    onChange: cb.onUpdateWindow,
    onSnapGuides: cb.onSnapGuides,
  })

  let fullscreenDetect: FullscreenDetect | null = null
  const canvasLoop = new Canvas2D(cb.canvasEl, cb.state, cb.isHost ? keyboardInput : null, {
    authority: cb.isHost,
    getWindowId: () => (cb.isHost ? 'main' : cb.ownWindowId),
    showFullMap: () => cb.getMode() === 'physical' && !cb.isDesktopActive?.() &&
      (fullscreenDetect?.shouldShowFullMap() ?? false),
    getScale: () =>
      cb.getMode() === 'virtual' ? cb.getVirtualScale() : windowManager.getRenderScale(),
    isPaused: () => cb.isPaused() || Boolean(cb.isDesktopActive?.()),
    sound: cb.sound,
    beforeRender: () => {
      windowManager.beforeRender()
      fullscreenDetect?.refresh()
    },
    afterTick: () => {
      if (!cb.isDesktopActive?.()) levelManager.checkVictory()
    },
    onReset: (reason) => levelManager.reset(reason),
    onFrameSync: () => {
      windowManager.afterTick()
      cb.onSyncUi()
    },
  })
  if (cb.isHost) {
    fullscreenDetect = new FullscreenDetect({
      needsWindowedMode: () => windowManager.hasToolWindow(),
      onChange: cb.onFullscreenChange,
      onCountdown: cb.onFullscreenCountdown,
      onTimeout: () => windowManager.enterVirtualMode('fullscreen'),
      onRestoreHint: () => cb.onToast('若仍处于全屏，请按 F11 或 Esc 还原'),
    })
    if (cb.getMode() === 'physical') fullscreenDetect.start()
  }

  windowManager.start()
  canvasLoop.start()
  cb.onSyncUi()

  return {
    windowManager,
    levelManager,
    fullscreenDetect,
    dispose: () => {
      stageObserver.disconnect()
      mouseInput.dispose()
      keyboardInput.dispose()
      canvasLoop.dispose()
      levelManager.dispose()
      windowManager.dispose()
      fullscreenDetect?.stop()
    },
  }
}
