import type { LevelData, WindowLayoutTarget, WindowSettings } from '../utils/types'
import { PopupHandoff } from './PopupHandoff'
import { WindowExtensionBridge } from './WindowExtensionBridge'
import {
  formatFitToast,
  isCloseToTargetSize,
  isDomWindowSuitable,
  isPopupUrl,
  refineResizedWindow,
  resizeWindowBoundsWithBridge,
  startNativeProbe,
  type StartupWindowFitCallbacks,
} from './WindowResizeOps'
import {
  getTargetWindowLayout,
  isResizableWindowContext,
  loadWindowSettings,
  readChromeMetrics,
  readScreenBounds,
  saveWindowSettings,
  tryResizeCurrentWindow,
} from './WindowSizer'

export type ApplyWindowSizeResult = 'resized' | 'needs-extension' | 'opened-popup' | 'blocked'

interface StartupContext {
  level: LevelData
  canvas: HTMLCanvasElement | null
  isFullscreen: () => boolean
}

interface PendingApplyContext {
  level: LevelData
  canvas: HTMLCanvasElement | null
  muted: boolean
}

export class StartupWindowFit {
  private readonly callbacks: StartupWindowFitCallbacks
  private readonly extensionBridge: WindowExtensionBridge
  private readonly popupHandoff: PopupHandoff
  private readonly nativeResizable = isResizableWindowContext()
  private settings: WindowSettings
  private canResizeInPlace: boolean
  private extensionConnected: boolean
  private extensionGuideOpen = false
  private pendingApplyAfterConnect = false
  private pendingApplyCtx: PendingApplyContext | null = null
  private verifyTimer: number | null = null
  private applyToken = 0
  private evaluatingStartup = false
  private disposed = false
  private lastCtx: StartupContext | null = null

  constructor(callbacks: StartupWindowFitCallbacks) {
    this.callbacks = callbacks
    this.settings = loadWindowSettings()
    this.extensionBridge = new WindowExtensionBridge({
      onReadyChange: (ready) => this.handleExtensionReady(ready),
    })
    this.popupHandoff = new PopupHandoff({
      onOpened: () => {
        callbacks.onPromptChange(false)
        callbacks.onSuspendHost()
        callbacks.onHandedOffChange(true)
      },
      onResumed: () => { callbacks.onHandedOffChange(false); callbacks.onResumeHost() },
    })
    this.extensionConnected = this.extensionBridge.isAvailable()
    this.canResizeInPlace = this.nativeResizable || this.extensionConnected
  }

  getSettings(): WindowSettings { return { ...this.settings } }
  getCanResizeInPlace(): boolean { return this.canResizeInPlace }
  getExtensionConnected(): boolean { return this.extensionConnected }

  updateSettings(next: WindowSettings, level: LevelData, canvas?: HTMLCanvasElement | null): void {
    this.settings = { ...next }
    saveWindowSettings(this.settings)
    this.callbacks.onSettingsChange(this.getSettings())
    this.refreshTarget(level, canvas)
  }

  computeTarget(level: LevelData, canvas?: HTMLCanvasElement | null): WindowLayoutTarget {
    return getTargetWindowLayout(
      this.settings.sizePreset, level, readScreenBounds(), readChromeMetrics(canvas, isPopupUrl()),
    )
  }

  refreshTarget(level: LevelData, canvas?: HTMLCanvasElement | null): WindowLayoutTarget {
    const target = this.computeTarget(level, canvas)
    this.callbacks.onTargetChange(target)
    return target
  }

  handleViewportChange(level: LevelData, canvas: HTMLCanvasElement | null): void {
    this.lastCtx = { level, canvas, isFullscreen: this.lastCtx?.isFullscreen ?? (() => false) }
    this.refreshTarget(level, canvas)
    if (this.isCurrentlySuitable(canvas)) this.callbacks.onPromptChange(false)
  }

  isCurrentlySuitable(canvas?: HTMLCanvasElement | null): boolean {
    return isDomWindowSuitable(canvas)
  }

  evaluateStartup(level: LevelData, canvas: HTMLCanvasElement | null, isFs: () => boolean): void {
    this.lastCtx = { level, canvas, isFullscreen: isFs }
    this.refreshTarget(level, canvas)
    if (this.settings.autoFitOnOpen) void this.runStartupEvaluation(level, canvas, isFs)
  }

  applyPlayableWindowSize(
    level: LevelData,
    canvas: HTMLCanvasElement | null,
    muted: boolean,
  ): ApplyWindowSizeResult {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    const target = this.refreshTarget(level, canvas)
    if (this.nativeResizable) {
      tryResizeCurrentWindow(target)
      this.finishResize(target, canvas, formatFitToast('manual', target), true)
      return 'resized'
    }
    if (this.extensionBridge.isAvailable()) {
      this.setExtensionConnected(true)
      this.setExtensionGuideOpen(false)
      this.pendingApplyAfterConnect = false
      this.pendingApplyCtx = null
      void this.applyViaExtension(target, level, canvas, muted)
      return 'resized'
    }
    this.pendingApplyAfterConnect = true
    this.pendingApplyCtx = { level, canvas, muted }
    void this.waitAndApplyOrShowGuide(level, canvas, muted)
    return 'needs-extension'
  }

  async retryExtensionAndApply(): Promise<boolean> {
    const ctx = this.pendingApplyCtx ?? (
      this.lastCtx
        ? { level: this.lastCtx.level, canvas: this.lastCtx.canvas, muted: false }
        : null
    )
    const ready = await this.extensionBridge.waitForReady(350)
    if (!ready || this.disposed) return false
    this.setExtensionConnected(true)
    this.setExtensionGuideOpen(false)
    this.pendingApplyAfterConnect = false
    this.pendingApplyCtx = null
    if (ctx) {
      const target = this.refreshTarget(ctx.level, ctx.canvas)
      await this.applyViaExtension(target, ctx.level, ctx.canvas, ctx.muted)
    }
    return true
  }

  openFallbackPopup(
    level: LevelData,
    canvas: HTMLCanvasElement | null,
    muted: boolean,
  ): ApplyWindowSizeResult {
    this.pendingApplyAfterConnect = false
    this.pendingApplyCtx = null
    this.setExtensionGuideOpen(false)
    const target = getTargetWindowLayout(
      this.settings.sizePreset, level, readScreenBounds(), readChromeMetrics(canvas, true),
    )
    this.callbacks.onTargetChange(target)
    return this.openPopupOrWarn(target, level.id, muted)
  }

  dismissExtensionGuide(): void {
    this.pendingApplyAfterConnect = false
    this.pendingApplyCtx = null
    this.setExtensionGuideOpen(false)
  }

  focusPopup(): void { this.popupHandoff.focus() }
  resumeHere(): void { this.popupHandoff.resumeHere() }
  dismissPrompt(): void { this.callbacks.onPromptChange(false) }

  dispose(): void {
    this.disposed = true
    this.clearVerifyTimer()
    this.popupHandoff.dispose()
    this.extensionBridge.dispose()
  }

  private async runStartupEvaluation(
    level: LevelData,
    canvas: HTMLCanvasElement | null,
    isFs: () => boolean,
  ): Promise<void> {
    this.evaluatingStartup = true
    try {
      if (!this.canResizeInPlace) await this.extensionBridge.waitForReady(120)
      if (this.disposed) return
      const target = this.refreshTarget(level, canvas)
      if (this.canResizeInPlace) { await this.autoFitInPlace(target, canvas); return }
      if (this.isCurrentlySuitable(canvas)) { this.callbacks.onPromptChange(false); return }
      this.clearVerifyTimer()
      this.verifyTimer = startNativeProbe(
        target, canvas, this.callbacks,
        () => { this.canResizeInPlace = true },
        isFs, () => { this.verifyTimer = null },
      )
    } finally { this.evaluatingStartup = false }
  }

  private async autoFitInPlace(
    target: WindowLayoutTarget,
    canvas: HTMLCanvasElement | null,
  ): Promise<void> {
    if (isCloseToTargetSize(target, canvas) && this.isCurrentlySuitable(canvas)) {
      this.callbacks.onPromptChange(false)
      return
    }
    if (this.nativeResizable) {
      tryResizeCurrentWindow(target)
      this.finishResize(target, canvas, formatFitToast('auto', target), false)
      return
    }
    const res = await resizeWindowBoundsWithBridge(this.extensionBridge, target)
    if (!res.ok || this.disposed) return
    if (
      res.window?.width &&
      res.window.width > target.outerWidth + 24 &&
      this.lastCtx?.level.pool
    ) {
      this.callbacks.onBrowserMinWidthClamped?.(res.window.width)
    }
    this.callbacks.onAutoApplied?.()
    this.finishResize(target, canvas, formatFitToast('extension-auto', target), false)
  }

  private async waitAndApplyOrShowGuide(
    level: LevelData,
    canvas: HTMLCanvasElement | null,
    muted: boolean,
  ): Promise<void> {
    const token = ++this.applyToken
    const ready = await this.extensionBridge.waitForReady(150)
    if (this.disposed || token !== this.applyToken) return
    if (ready) {
      this.setExtensionConnected(true)
      this.setExtensionGuideOpen(false)
      this.pendingApplyAfterConnect = false
      this.pendingApplyCtx = null
      const target = this.refreshTarget(level, canvas)
      await this.applyViaExtension(target, level, canvas, muted)
      return
    }
    this.setExtensionGuideOpen(true)
  }

  private async applyViaExtension(
    target: WindowLayoutTarget,
    level: LevelData,
    canvas: HTMLCanvasElement | null,
    muted: boolean,
  ): Promise<void> {
    const token = ++this.applyToken
    const res = await resizeWindowBoundsWithBridge(this.extensionBridge, target)
    if (this.disposed || token !== this.applyToken) return
    if (res.ok) {
      if (res.window?.width && res.window.width > target.outerWidth + 24 && level.pool) {
        this.callbacks.onBrowserMinWidthClamped?.(res.window.width)
      }
      this.finishResize(target, canvas, formatFitToast('extension-manual', target), true)
      return
    }
    this.setExtensionConnected(false)
    this.pendingApplyAfterConnect = true
    this.pendingApplyCtx = { level, canvas, muted }
    this.setExtensionGuideOpen(true)
    this.callbacks.onToast('窗口适配扩展未响应，请确认扩展已启用后重试')
  }

  private finishResize(
    target: WindowLayoutTarget,
    canvas: HTMLCanvasElement | null,
    message: string,
    repositionTool: boolean,
  ): void {
    this.callbacks.onPromptChange(false)
    this.callbacks.onAfterResize?.(repositionTool)
    this.callbacks.onToast(message)
    this.clearVerifyTimer()
    this.verifyTimer = window.setTimeout(() => {
      this.verifyTimer = null
      void (async () => {
        await refineResizedWindow(
          target, canvas, this.nativeResizable, this.extensionConnected, this.extensionBridge,
        )
        if (this.disposed) return
        this.callbacks.onSyncWorldOrigin?.()
        if (repositionTool) this.callbacks.onRepositionTool()
      })()
    }, 180)
  }

  private openPopupOrWarn(
    target: WindowLayoutTarget,
    levelId: number,
    muted: boolean,
  ): ApplyWindowSizeResult {
    if (this.popupHandoff.open(target, levelId, muted)) return 'opened-popup'
    tryResizeCurrentWindow(target)
    this.callbacks.onToast('独立适玩窗口被拦截，请允许弹窗或按 Ctrl+V 使用虚拟模式')
    return 'blocked'
  }

  private handleExtensionReady(ready: boolean): void {
    this.setExtensionConnected(ready)
    if (this.lastCtx) this.refreshTarget(this.lastCtx.level, this.lastCtx.canvas)
    if (!ready) return
    if (this.pendingApplyAfterConnect) {
      const ctx = this.pendingApplyCtx ?? (
        this.lastCtx
          ? { level: this.lastCtx.level, canvas: this.lastCtx.canvas, muted: false }
          : null
      )
      this.pendingApplyAfterConnect = false
      this.pendingApplyCtx = null
      this.setExtensionGuideOpen(false)
      if (ctx) {
        const target = this.refreshTarget(ctx.level, ctx.canvas)
        void this.applyViaExtension(target, ctx.level, ctx.canvas, ctx.muted)
        return
      }
    }
    if (this.evaluatingStartup || !this.lastCtx || !this.settings.autoFitOnOpen) return
    void this.runStartupEvaluation(
      this.lastCtx.level, this.lastCtx.canvas, this.lastCtx.isFullscreen,
    )
  }

  private setExtensionConnected(connected: boolean): void {
    const nextResizable = this.nativeResizable || connected
    if (this.extensionConnected !== connected) {
      this.extensionConnected = connected
      this.callbacks.onExtensionChange?.(connected)
    }
    if (this.canResizeInPlace !== nextResizable) {
      this.canResizeInPlace = nextResizable
      this.callbacks.onCanResizeChange?.(nextResizable)
    }
  }

  private setExtensionGuideOpen(open: boolean): void {
    if (this.extensionGuideOpen === open) return
    this.extensionGuideOpen = open
    this.callbacks.onExtensionGuideChange?.(open)
  }

  private clearVerifyTimer(): void {
    if (this.verifyTimer === null) return
    window.clearTimeout(this.verifyTimer)
    this.verifyTimer = null
  }
}
