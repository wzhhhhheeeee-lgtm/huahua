import {
  FULLSCREEN_AUTO_FALLBACK_SEC,
  FULLSCREEN_TOLERANCE_PX,
} from '../utils/constants'

const FULL_MAP_SETTLE_MS = 150

type WindowBounds = Pick<Window, 'screenX' | 'screenY' | 'outerWidth' | 'outerHeight' | 'screen'>

function isFullscreenWindow(bounds: WindowBounds, apiFullscreen: boolean): boolean {
  return apiFullscreen || (
    Math.abs(bounds.outerWidth - bounds.screen.width) <= FULLSCREEN_TOLERANCE_PX &&
    Math.abs(bounds.outerHeight - bounds.screen.height) <= FULLSCREEN_TOLERANCE_PX
  )
}

export function isExpandedWindow(bounds: WindowBounds, apiFullscreen: boolean): boolean {
  if (apiFullscreen) return true
  const screen = bounds.screen as Screen & { availLeft?: number; availTop?: number }
  const left = screen.availLeft ?? 0
  const top = screen.availTop ?? 0
  const right = left + screen.availWidth
  const bottom = top + screen.availHeight
  // Maximized Chromium windows can extend beyond the work area by the invisible resize border.
  const roundingTolerance = 2
  return bounds.outerWidth <= screen.width + 2 * FULLSCREEN_TOLERANCE_PX &&
    bounds.outerHeight <= screen.height + 2 * FULLSCREEN_TOLERANCE_PX &&
    bounds.screenX >= left - FULLSCREEN_TOLERANCE_PX &&
    bounds.screenX <= left + roundingTolerance &&
    bounds.screenY >= top - FULLSCREEN_TOLERANCE_PX &&
    bounds.screenY <= top + roundingTolerance &&
    bounds.screenX + bounds.outerWidth >= right - roundingTolerance &&
    bounds.screenY + bounds.outerHeight >= bottom - roundingTolerance
}

interface FullscreenDetectCallbacks {
  needsWindowedMode: () => boolean
  onChange: (isFullscreen: boolean) => void
  onCountdown?: (secondsLeft: number) => void
  onTimeout?: () => void
  onRestoreHint: () => void
}

export class FullscreenDetect {
  private readonly callbacks: FullscreenDetectCallbacks
  private visible = false
  private running = false
  private expandedSince: number | null = null
  private secondsLeft = FULLSCREEN_AUTO_FALLBACK_SEC
  private timer: number | null = null

  constructor(callbacks: FullscreenDetectCallbacks) {
    this.callbacks = callbacks
  }

  start(): void {
    if (this.running) return
    this.running = true
    document.addEventListener('fullscreenchange', this.refresh)
    window.addEventListener('resize', this.refresh)
    this.refresh()
  }

  stop(): void {
    this.running = false
    this.clearTimer()
    document.removeEventListener('fullscreenchange', this.refresh)
    window.removeEventListener('resize', this.refresh)
    this.visible = false
    this.expandedSince = null
  }

  shouldShowFullMap(now = performance.now()): boolean {
    if (!this.running || this.callbacks.needsWindowedMode() ||
        !isExpandedWindow(window, Boolean(document.fullscreenElement))) {
      this.expandedSince = null
      return false
    }
    this.expandedSince ??= now
    return now - this.expandedSince >= FULL_MAP_SETTLE_MS
  }

  restore(): void {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined)
    }
    this.callbacks.onRestoreHint()
    this.refresh()
  }

  readonly refresh = (): void => {
    if (!this.running) return
    const detected = this.callbacks.needsWindowedMode() &&
      isFullscreenWindow(window, Boolean(document.fullscreenElement))

    if (detected === this.visible) return
    this.visible = detected
    this.callbacks.onChange(detected)
    if (detected) this.startCountdown()
    else this.clearTimer()
  }

  private startCountdown(): void {
    this.clearTimer()
    this.secondsLeft = FULLSCREEN_AUTO_FALLBACK_SEC
    this.callbacks.onCountdown?.(this.secondsLeft)
    this.timer = window.setInterval(() => {
      if (!this.running || !this.visible) {
        this.clearTimer()
        return
      }
      this.secondsLeft -= 1
      this.callbacks.onCountdown?.(Math.max(0, this.secondsLeft))
      if (this.secondsLeft <= 0) {
        this.clearTimer()
        this.callbacks.onTimeout?.()
      }
    }, 1000)
  }

  private clearTimer(): void {
    if (this.timer === null) return
    window.clearInterval(this.timer)
    this.timer = null
  }
}
