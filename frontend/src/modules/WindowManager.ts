import { getBrowserViewport, getBrowserZoom } from '../core/CoordinateMapper'
import type { GameState } from '../core/GameState'
import type { GameWindow, Point, RemoteInputPayload, VirtualModeReason, WindowMode } from '../utils/types'
import {
  openToolPopup,
  repositionToolPopup,
  sameWindowRect,
  toWorldWindowRect,
  virtualModeReasonToast,
} from './ToolWindowLayout'
import { enterVirtualMode as layoutVirtualWindows, exitVirtualMode } from './VirtualWindow'
import { WindowSync } from './WindowSync'

interface WindowManagerCallbacks {
  initialMode?: WindowMode
  getCanvasElement?: () => HTMLCanvasElement | null
  getStageSize?: () => { width: number; height: number }
  onModeChange: (mode: WindowMode) => void
  onStageRectChange: (windowRect: GameWindow) => void
  onPhysicalAlignChange?: (align: Point) => void
  onRemoteInput?: (sourceId: string, input: RemoteInputPayload) => void
  onRemoteInputClear?: (sourceId?: string) => void
  onToast: (message: string) => void
}

export class WindowManager {
  mode: WindowMode
  private readonly state: GameState
  private readonly isHost: boolean
  private readonly ownWindowId: string
  private readonly callbacks: WindowManagerCallbacks
  private hostRect: GameWindow
  private lastViewportRect: GameWindow | null = null
  private lastStageSize = { width: 0, height: 0 }
  private sync: WindowSync | null = null
  private toolWindow: Window | null = null
  private closePollTimer: number | null = null
  private popupFallbackTimer: number | null = null
  private zoomSample: { dpr: number; screenWidth: number; screenHeight: number; zoom: number; calibrated: boolean } | null = null
  private measuredInsets: { x: number; y: number; frameWidth: number; frameHeight: number; zoom: number; dpr: number } | null = null

  constructor(
    state: GameState,
    isHost: boolean,
    ownWindowId: string,
    callbacks: WindowManagerCallbacks,
  ) {
    this.state = state
    this.isHost = isHost
    this.ownWindowId = ownWindowId
    this.callbacks = callbacks
    this.mode = callbacks.initialMode ?? 'physical'
    this.hostRect = this.readOwnViewport('main')
  }

  start(): void {
    window.addEventListener('pointermove', this.measureInsets)
    window.addEventListener('pointerdown', this.measureInsets)
    this.hostRect = this.readOwnViewport('main')
    if (!this.isHost) {
      this.state.replaceWindows([this.readOwnViewport(this.ownWindowId)])
      this.setupViewportSync()
      return
    }
    this.state.worldOrigin = this.mode === 'virtual'
      ? { x: 0, y: 0 }
      : { x: this.hostRect.screenX, y: this.hostRect.screenY }
    if (this.mode === 'virtual') {
      this.lastStageSize = this.readStageSize()
      this.layoutVirtualWindows()
      this.callbacks.onModeChange(this.mode)
    } else {
      this.state.replaceWindows([this.getWorldHostRect()])
      this.callbacks.onStageRectChange(this.getStageRect())
      this.setupHostSync()
    }
    this.closePollTimer = window.setInterval(this.checkToolWindow, 500)
  }

  beforeRender(): void {
    const stageSize = this.readStageSize()
    const stageResized = stageSize.width !== this.lastStageSize.width || stageSize.height !== this.lastStageSize.height
    if (this.mode === 'virtual') {
      if (stageResized) {
        this.lastStageSize = stageSize
        this.hostRect = getBrowserViewport('main')
        this.layoutVirtualWindows()
      }
      return
    }

    const currentHost = this.readOwnViewport(this.isHost ? 'main' : this.ownWindowId)
    if (!sameWindowRect(currentHost, this.hostRect) || stageResized) {
      this.hostRect = currentHost
      this.lastStageSize = stageSize
      this.callbacks.onStageRectChange(this.getStageRect())
    }
    if (!this.isHost) {
      const rawSelf = toWorldWindowRect(currentHost, this.state.worldOrigin, this.ownWindowId)
      const self = this.applyPhysicalAlign(rawSelf)
      const changed = !this.lastViewportRect || !sameWindowRect(self, this.lastViewportRect)
      this.lastViewportRect = self
      this.state.setWindowGeometryOnly(self)
      this.sync?.updateViewportRect(self, this.getEffectiveZoom(), changed)
      return
    }
    const worldHost = this.getWorldHostRect()
    const previous = this.state.windows.find(item => item.id === worldHost.id)
    if (!previous || !sameWindowRect(previous, worldHost)) {
      this.state.upsertWindow(worldHost)
      this.sync?.updateHostRect(worldHost)
    }
  }

  afterTick(): void {
    if (this.isHost && this.mode === 'physical' && this.sync?.hasConnectedViewports()) {
      this.sync.broadcastFrame(this.state)
    }
  }

  getStageRect(): GameWindow {
    const stage = this.callbacks.getStageSize?.()
    const width = Math.max(1, stage?.width ?? this.hostRect.width)
    const height = Math.max(1, stage?.height ?? this.hostRect.height)
    if (this.mode === 'virtual') return { id: 'main', screenX: 0, screenY: 0, width, height }
    return {
      id: 'main',
      screenX: this.hostRect.screenX - this.state.worldOrigin.x,
      screenY: this.hostRect.screenY - this.state.worldOrigin.y,
      width,
      height,
    }
  }

  hasToolWindow(): boolean {
    return Boolean(this.toolWindow && !this.toolWindow.closed) ||
      this.state.windows.some(windowRect => windowRect.id !== 'main')
  }

  openToolWindow(): void {
    if (!this.isHost || this.mode !== 'physical') return
    if (this.toolWindow && !this.toolWindow.closed) { this.toolWindow.focus(); return }
    if (this.popupFallbackTimer !== null) window.clearTimeout(this.popupFallbackTimer)
    this.toolWindow = openToolPopup(this.state, this.callbacks.getCanvasElement?.())
    if (this.toolWindow) return
    this.popupFallbackTimer = window.setTimeout(() => {
      this.popupFallbackTimer = null
      if (this.mode === 'physical' && !this.sync?.hasConnectedViewports()) {
        this.enterVirtualMode('popup_blocked')
      }
    }, 450)
  }

  syncWorldOriginToHost(): void {
    if (!this.isHost || this.mode !== 'physical') return
    this.hostRect = this.readOwnViewport('main')
    this.state.worldOrigin = { x: this.hostRect.screenX, y: this.hostRect.screenY }
    delete this.state.levelRuntime.physicalWaterReferenceWidth
    const worldHost = this.getWorldHostRect()
    this.state.upsertWindow(worldHost)
    this.sync?.updateHostRect(worldHost)
    this.callbacks.onStageRectChange(this.getStageRect())
  }

  enterVirtualMode(reason: VirtualModeReason): void {
    if (!this.isHost || this.mode === 'virtual') return
    this.sync?.requestVirtualMode(reason)
    this.sync?.dispose()
    this.sync = null
    this.toolWindow?.close()
    this.toolWindow = null
    this.mode = 'virtual'
    this.state.worldOrigin = { x: 0, y: 0 }
    this.lastStageSize = this.readStageSize()
    this.layoutVirtualWindows()
    this.callbacks.onModeChange(this.mode)
    this.callbacks.onToast(virtualModeReasonToast(reason))
  }

  enterPhysicalMode(): void {
    if (!this.isHost || this.mode === 'physical') return
    this.mode = 'physical'
    this.hostRect = this.readOwnViewport('main')
    this.state.worldOrigin = { x: this.hostRect.screenX, y: this.hostRect.screenY }
    exitVirtualMode(this.state, this.getWorldHostRect())
    this.setupHostSync()
    this.callbacks.onStageRectChange(this.getStageRect())
    this.callbacks.onModeChange(this.mode)
    this.callbacks.onToast('已切换真实多窗口，请点击“工具窗”')
  }

  toggleVirtualMode(): void {
    if (this.mode === 'virtual') this.enterPhysicalMode()
    else this.enterVirtualMode('user_request')
  }

  requestVirtualMode(reason: VirtualModeReason): void {
    this.sync?.requestVirtualMode(reason)
  }

  sendRemoteInput(input: RemoteInputPayload): void {
    if (this.isHost || this.mode !== 'physical') return
    this.sync?.sendRemoteInput(input)
  }

  updateWindow(windowRect: GameWindow): void {
    this.state.upsertWindow(windowRect)
  }

  resetLevelWindows(): void {
    if (!this.isHost) return
    if (this.mode === 'virtual') { this.layoutVirtualWindows(); return }
    if (this.toolWindow && !this.toolWindow.closed) {
      repositionToolPopup(this.toolWindow, this.state, this.callbacks.getCanvasElement?.())
      return
    }
    this.state.replaceWindows([this.getWorldHostRect()])
  }

  dispose(): void {
    window.removeEventListener('pointermove', this.measureInsets)
    window.removeEventListener('pointerdown', this.measureInsets)
    if (this.popupFallbackTimer !== null) window.clearTimeout(this.popupFallbackTimer)
    if (this.closePollTimer !== null) window.clearInterval(this.closePollTimer)
    this.popupFallbackTimer = null
    this.closePollTimer = null
    this.sync?.dispose()
    this.sync = null
    if (this.isHost) this.toolWindow?.close()
    this.toolWindow = null
  }

  getEffectiveZoom(): number {
    const dpr = window.devicePixelRatio || 1
    const screenWidth = window.screen.width
    const screenHeight = window.screen.height
    let sample = this.zoomSample
    if (!window.outerWidth || !window.innerWidth || !window.outerHeight || !window.innerHeight) {
      return sample?.zoom ?? 1
    }
    if (!sample || sample.dpr !== dpr || sample.screenWidth !== screenWidth || sample.screenHeight !== screenHeight) {
      // Page zoom changes DPR. Dragging a border or toggling browser chrome does not.
      const sameDisplaySize = sample?.screenWidth === screenWidth && sample?.screenHeight === screenHeight
      const scaledZoom = sample && sameDisplaySize ? sample.zoom * dpr / sample.dpr : 0
      const zoom = scaledZoom >= 0.25 && scaledZoom <= 4 ? scaledZoom : getBrowserZoom()
      sample = { dpr, screenWidth, screenHeight, zoom, calibrated: false }
      this.zoomSample = sample
    }

    if (this.isHost && !sample.calibrated) {
      const peerZoom = this.sync?.getPeerZoom()
      if (peerZoom != null) {
        // Use the popup to calibrate once, then hold the result as its chrome changes.
        sample.zoom = peerZoom
        sample.calibrated = true
      }
    }
    return sample.zoom
  }

  getRenderScale(): number | undefined {
    if (this.mode === 'virtual') return undefined
    const zoom = this.getEffectiveZoom()
    return zoom > 0 ? 1 / zoom : 1
  }

  private readStageSize(): { width: number; height: number } {
    return this.callbacks.getStageSize?.() ?? { width: window.innerWidth, height: window.innerHeight }
  }

  // A pointer sample gives the inner viewport's screen origin even when the
  // browser's side and bottom borders have different thicknesses.
  private readonly measureInsets = (event: PointerEvent): void => {
    if (this.mode !== 'physical' || !event.isTrusted || document.pointerLockElement) return
    const zoom = this.getEffectiveZoom()
    this.measuredInsets = {
      x: event.screenX - event.clientX * zoom - window.screenX,
      y: event.screenY - event.clientY * zoom - window.screenY,
      frameWidth: window.outerWidth - window.innerWidth * zoom,
      frameHeight: window.outerHeight - window.innerHeight * zoom,
      zoom,
      dpr: window.devicePixelRatio,
    }
  }

  private readOwnViewport(id: string): GameWindow {
    const zoom = this.getEffectiveZoom()
    const canvas = this.callbacks.getCanvasElement?.()
    const viewport = getBrowserViewport(id, canvas, zoom)
    const sample = this.measuredInsets
    if (this.mode !== 'physical' || !sample || sample.zoom !== zoom ||
        sample.dpr !== window.devicePixelRatio ||
        Math.abs(sample.frameWidth - (window.outerWidth - window.innerWidth * zoom)) > 1 ||
        Math.abs(sample.frameHeight - (window.outerHeight - window.innerHeight * zoom)) > 1) {
      return viewport
    }
    const rect = canvas?.getBoundingClientRect()
    viewport.screenX = Math.round(window.screenX + sample.x + (rect?.left ?? 0) * zoom)
    viewport.screenY = Math.round(window.screenY + sample.y + (rect?.top ?? 0) * zoom)
    return viewport
  }

  nudgePhysicalAlign(dx: number, dy: number): void {
    if (!this.isHost) return
    this.state.setPhysicalAlign({
      x: this.state.physicalAlign.x + dx,
      y: this.state.physicalAlign.y + dy,
    })
    this.callbacks.onPhysicalAlignChange?.({ ...this.state.physicalAlign })
    if (this.mode === 'physical') this.sync?.broadcastFrame(this.state)
  }

  resetPhysicalAlign(): void {
    if (!this.isHost) return
    this.state.setPhysicalAlign({ x: 0, y: 0 })
    this.callbacks.onPhysicalAlignChange?.({ ...this.state.physicalAlign })
    if (this.mode === 'physical') this.sync?.broadcastFrame(this.state)
  }

  private applyPhysicalAlign(windowRect: GameWindow): GameWindow {
    const align = this.state.physicalAlign
    if (align.x === 0 && align.y === 0) return windowRect
    return {
      ...windowRect,
      screenX: windowRect.screenX + align.x,
      screenY: windowRect.screenY + align.y,
    }
  }

  private setupHostSync(): void {
    this.sync = new WindowSync('host', 'main', {
      onWindowsChange: (windows) => this.state.replaceWindows(windows),
      onRemoteInput: (sourceId, input) => {
        if (input.alignReset) this.resetPhysicalAlign()
        else if (input.alignDelta) this.nudgePhysicalAlign(input.alignDelta.x, input.alignDelta.y)
        this.callbacks.onRemoteInput?.(sourceId, input)
      },
      onRemoteInputClear: (sourceId) => this.callbacks.onRemoteInputClear?.(sourceId),
      onWindowClosed: () => this.enterVirtualMode('window_closed'),
      onSwitchToVirtual: (reason) => this.enterVirtualMode(reason),
    })
    this.sync.updateHostRect(this.getWorldHostRect())
  }

  private setupViewportSync(): void {
    this.sync = new WindowSync('viewport', this.ownWindowId, {
      onSnapshot: (snapshot) => this.state.applySnapshot(snapshot),
      onSwitchToVirtual: () => window.close(),
    })
    const viewport = this.applyPhysicalAlign(
      toWorldWindowRect(this.readOwnViewport(this.ownWindowId), this.state.worldOrigin, this.ownWindowId),
    )
    this.sync.updateViewportRect(viewport, this.getEffectiveZoom(), true)
  }

  private layoutVirtualWindows(): void {
    const stageRect = this.getStageRect()
    delete this.state.levelRuntime.physicalWaterReferenceWidth
    layoutVirtualWindows(this.state, stageRect)
    this.callbacks.onStageRectChange(stageRect)
  }

  private getWorldHostRect(): GameWindow {
    if (this.state.level.pool) {
      const runtime = this.state.levelRuntime
      runtime.physicalWaterReferenceWidth = Math.max(runtime.physicalWaterReferenceWidth ?? 0, this.hostRect.width)
    }
    return toWorldWindowRect(this.hostRect, this.state.worldOrigin, 'main')
  }

  private readonly checkToolWindow = (): void => {
    if (!this.toolWindow?.closed || this.mode !== 'physical') return
    this.toolWindow = null
    this.enterVirtualMode('window_closed')
  }
}
