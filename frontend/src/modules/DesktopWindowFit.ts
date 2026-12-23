import {
  DESKTOP_MODE_FIT_MARGIN_PX,
  DESKTOP_MODE_FIT_MIN_HEIGHT,
  DESKTOP_MODE_FIT_MIN_WIDTH,
  DESKTOP_MODE_WINDOW_GAP_PX,
} from '../utils/constants'
import { WindowExtensionBridge } from './WindowExtensionBridge'
import type { WindowBoundsPayload } from './WindowExtensionBridge'
import { isResizableWindowContext, readScreenBounds } from './WindowSizer'
import type { ScreenBounds } from './WindowSizer'

export interface WindowBoundsSnapshot {
  left: number
  top: number
  width: number
  height: number
}

export type DesktopFitResult = 'fitted' | 'skipped' | 'unavailable'

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

function readDevicePixelRatio(): number {
  const ratio = window.devicePixelRatio
  return typeof ratio === 'number' && Number.isFinite(ratio) && ratio > 0 ? ratio : 1
}

export function readCurrentWindowBounds(): WindowBoundsSnapshot {
  const screen = readScreenBounds()
  return {
    left: typeof window.screenX === 'number' ? window.screenX : screen.availLeft,
    top: typeof window.screenY === 'number' ? window.screenY : screen.availTop,
    width: window.outerWidth,
    height: window.outerHeight,
  }
}

export function desktopFitGap(devicePixelRatio: number): number {
  const ratio =
    typeof devicePixelRatio === 'number' && Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
      ? devicePixelRatio
      : 1
  return Math.max(DESKTOP_MODE_WINDOW_GAP_PX, Math.round(DESKTOP_MODE_WINDOW_GAP_PX * ratio))
}

export function isDesktopFitNeeded(
  bounds: WindowBoundsSnapshot,
  screen: ScreenBounds,
  gap = desktopFitGap(1),
): boolean {
  const fullWidth = bounds.width >= screen.availWidth - DESKTOP_MODE_FIT_MARGIN_PX
  const fullHeight = bounds.height >= screen.availHeight - DESKTOP_MODE_FIT_MARGIN_PX
  const bottom = bounds.top + bounds.height
  const desiredBottom = screen.availTop + screen.availHeight - gap
  return (fullWidth && fullHeight) || bottom > desiredBottom
}

export function computeDesktopFitBounds(
  bounds: WindowBoundsSnapshot,
  screen: ScreenBounds,
  devicePixelRatio = 1,
): WindowBoundsPayload {
  const gap = desktopFitGap(devicePixelRatio)
  const maxWidth = Math.max(DESKTOP_MODE_FIT_MIN_WIDTH, screen.availWidth - 2 * DESKTOP_MODE_FIT_MARGIN_PX)
  const width = clamp(bounds.width, DESKTOP_MODE_FIT_MIN_WIDTH, maxWidth)
  const maxHeight = Math.max(1, screen.availHeight - gap)
  const height = clamp(bounds.height, Math.min(DESKTOP_MODE_FIT_MIN_HEIGHT, maxHeight), maxHeight)
  const desiredBottom = screen.availTop + screen.availHeight - gap
  const left = clamp(bounds.left, screen.availLeft, screen.availLeft + Math.max(0, maxWidth - width))
  return { left, top: desiredBottom - height, width, height }
}

function toPayload(bounds: WindowBoundsSnapshot): WindowBoundsPayload {
  return { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height }
}

/**
 * 进入窗外模式前自动摆窗：优先通过窗口适配扩展取消最大化并把窗口缩小、上移，
 * 让窗口下沿与任务栏之间露出桌面；弹出窗场景回退到原生 moveTo/resizeTo。
 * 摆窗成功后记录进入前的窗口快照，退出窗外模式时恢复原尺寸与位置。
 */
export class DesktopWindowFit {
  private readonly bridge = new WindowExtensionBridge()
  private readonly nativeResizable = isResizableWindowContext()
  private snapshot: WindowBoundsSnapshot | null = null
  private disposed = false

  isExtensionAvailable(): boolean {
    return !this.disposed && this.bridge.isAvailable()
  }

  async prepare(): Promise<DesktopFitResult> {
    if (this.disposed || typeof window === 'undefined') return 'skipped'
    const bounds = readCurrentWindowBounds()
    const screen = readScreenBounds()
    if (!isDesktopFitNeeded(bounds, screen, desktopFitGap(readDevicePixelRatio()))) return 'skipped'
    const payload = computeDesktopFitBounds(bounds, screen, readDevicePixelRatio())
    if (this.bridge.isAvailable() || await this.bridge.waitForReady(160)) {
      const result = await this.bridge.resizeWindow(payload)
      if (!result.ok) return 'unavailable'
      this.snapshot = bounds
      return 'fitted'
    }
    if (this.nativeResizable && this.applyNative(payload)) {
      this.snapshot = bounds
      return 'fitted'
    }
    return 'unavailable'
  }

  async restore(): Promise<boolean> {
    if (this.disposed || !this.snapshot || typeof window === 'undefined') return false
    const payload = toPayload(this.snapshot)
    this.snapshot = null
    if (this.bridge.isAvailable()) {
      const result = await this.bridge.resizeWindow(payload)
      return result.ok
    }
    if (this.nativeResizable) return this.applyNative(payload)
    return false
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.snapshot = null
    this.bridge.dispose()
  }

  private applyNative(payload: WindowBoundsPayload): boolean {
    try {
      window.moveTo(payload.left ?? 0, payload.top ?? 0)
      window.resizeTo(payload.width, payload.height)
      return true
    } catch {
      return false
    }
  }
}
