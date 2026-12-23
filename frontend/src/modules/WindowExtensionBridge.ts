import { getBrowserZoom } from '../core/CoordinateMapper'
import type { WindowLayoutTarget } from '../utils/types'

export const EXT_SOURCE = 'btw-window-extension'
export const PAGE_SOURCE = 'btw-game-page'
export const EXT_READY_ATTR = 'btwWindowExtension'

export interface WindowBoundsPayload {
  width: number
  height: number
  left?: number
  top?: number
}

export interface WindowResizeResult {
  ok: boolean
  error?: string
  window?: {
    left?: number
    top?: number
    width?: number
    height?: number
    state?: string
  }
}

interface PendingResize {
  resolve: (result: WindowResizeResult) => void
  timer: number
}

interface WindowExtensionBridgeCallbacks {
  onReadyChange?: (ready: boolean) => void
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function getTargetOrigin(): string {
  if (typeof window === 'undefined') return '*'
  const origin = window.location?.origin
  return origin && origin !== 'null' ? origin : '*'
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

export function toBoundsPayload(target: WindowLayoutTarget): WindowBoundsPayload {
  return {
    left: target.left,
    top: target.top,
    width: target.outerWidth,
    height: target.outerHeight,
  }
}

export function computeRefinedBounds(
  target: Pick<WindowLayoutTarget, 'canvasWidth' | 'canvasHeight'>,
  canvas: HTMLCanvasElement | null | undefined,
  bounds: { availWidth: number; availHeight: number; availLeft?: number; availTop?: number },
): WindowBoundsPayload | null {
  if (typeof window === 'undefined' || !canvas) return null
  if (canvas.clientWidth <= 0 || canvas.clientHeight <= 0) return null
  const zoom = getBrowserZoom()
  const deltaW = Math.round(target.canvasWidth - canvas.clientWidth * zoom)
  const deltaH = Math.round(target.canvasHeight - canvas.clientHeight * zoom)
  const nextW =
    Math.abs(deltaW) > 4
      ? clampNumber(window.outerWidth + deltaW, 360, bounds.availWidth - 12)
      : window.outerWidth
  const nextH =
    Math.abs(deltaH) > 4
      ? clampNumber(window.outerHeight + deltaH, 360, bounds.availHeight - 12)
      : window.outerHeight
  const appliedW = Math.round(nextW - window.outerWidth)
  const appliedH = Math.round(nextH - window.outerHeight)
  if (Math.abs(appliedW) <= 2 && Math.abs(appliedH) <= 2) return null

  const payload: WindowBoundsPayload = { width: Math.round(nextW), height: Math.round(nextH) }
  const availLeft = bounds.availLeft ?? 0
  const availTop = bounds.availTop ?? 0
  if (
    typeof window.screenX === 'number' &&
    window.screenX + payload.width > availLeft + bounds.availWidth
  ) {
    payload.left = Math.round(Math.max(availLeft, availLeft + bounds.availWidth - payload.width))
  }
  if (
    typeof window.screenY === 'number' &&
    window.screenY + payload.height > availTop + bounds.availHeight
  ) {
    payload.top = Math.round(Math.max(availTop, availTop + bounds.availHeight - payload.height))
  }
  return payload
}

export class WindowExtensionBridge {
  private readonly callbacks: WindowExtensionBridgeCallbacks
  private readonly pending = new Map<string, PendingResize>()
  private readonly readyWaiters: Array<(ready: boolean) => void> = []
  private ready = false
  private disposed = false
  private nextId = 1

  constructor(callbacks: WindowExtensionBridgeCallbacks = {}) {
    this.callbacks = callbacks
    this.ready = this.readDomFlag()
    if (typeof window !== 'undefined') {
      window.addEventListener('message', this.handleMessage)
      window.addEventListener('focus', this.handleFocus)
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', this.handleVisibilityChange)
      }
      this.ping()
    }
  }

  isAvailable(): boolean {
    if (this.disposed) return false
    if (this.ready) return true
    if (this.readDomFlag()) {
      this.setReady(true)
      return true
    }
    return false
  }

  ping(): void {
    if (this.disposed || typeof window === 'undefined') return
    window.postMessage({ source: PAGE_SOURCE, type: 'BTW_EXTENSION_PING' }, getTargetOrigin())
  }

  waitForReady(timeoutMs = 140): Promise<boolean> {
    if (this.isAvailable()) return Promise.resolve(true)
    if (this.disposed || typeof window === 'undefined') return Promise.resolve(false)
    this.ping()
    return new Promise((resolve) => {
      let settled = false
      const finish = (value: boolean): void => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        const idx = this.readyWaiters.indexOf(finish)
        if (idx >= 0) this.readyWaiters.splice(idx, 1)
        resolve(value)
      }
      const timer = window.setTimeout(() => finish(this.isAvailable()), timeoutMs)
      this.readyWaiters.push(finish)
    })
  }

  resizeWindow(payload: WindowBoundsPayload, timeoutMs = 2200): Promise<WindowResizeResult> {
    if (!this.isAvailable() || typeof window === 'undefined') {
      return Promise.resolve({ ok: false, error: 'extension_unavailable' })
    }
    const requestId = `btw-req-${this.nextId++}`
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(requestId)
        resolve({ ok: false, error: 'timeout' })
      }, timeoutMs)
      this.pending.set(requestId, { resolve, timer })
      window.postMessage(
        { source: PAGE_SOURCE, type: 'BTW_RESIZE_WINDOW', requestId, payload },
        getTargetOrigin(),
      )
    })
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (typeof window !== 'undefined') {
      window.removeEventListener('message', this.handleMessage)
      window.removeEventListener('focus', this.handleFocus)
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange)
    }
    for (const entry of this.pending.values()) {
      window.clearTimeout(entry.timer)
      entry.resolve({ ok: false, error: 'disposed' })
    }
    this.pending.clear()
    while (this.readyWaiters.length > 0) {
      this.readyWaiters.pop()?.(false)
    }
  }

  private readDomFlag(): boolean {
    if (typeof document === 'undefined') return false
    return document.documentElement?.dataset?.[EXT_READY_ATTR] === '1'
  }

  private setReady(next: boolean): void {
    if (this.ready === next) return
    this.ready = next
    this.callbacks.onReadyChange?.(next)
    if (next) {
      while (this.readyWaiters.length > 0) {
        this.readyWaiters.pop()?.(true)
      }
    }
  }

  private readonly handleFocus = (): void => {
    if (!this.disposed && !this.isAvailable()) this.ping()
  }

  private readonly handleVisibilityChange = (): void => {
    if (!this.disposed && document.visibilityState === 'visible' && !this.isAvailable()) {
      this.ping()
    }
  }

  private readonly handleMessage = (event: MessageEvent<unknown>): void => {
    if (this.disposed || typeof window === 'undefined') return
    if (event.source !== window) return
    const origin = window.location?.origin
    if (origin && origin !== 'null' && event.origin !== origin) return
    if (!isRecord(event.data) || event.data.source !== EXT_SOURCE) return

    if (event.data.type === 'BTW_EXTENSION_READY') {
      this.setReady(true)
      return
    }

    if (event.data.type === 'BTW_RESIZE_RESULT' && typeof event.data.requestId === 'string') {
      const entry = this.pending.get(event.data.requestId)
      if (!entry) return
      this.pending.delete(event.data.requestId)
      window.clearTimeout(entry.timer)
      const error = typeof event.data.error === 'string' ? event.data.error : undefined
      const rawWin = isRecord(event.data.window) ? event.data.window : null
      const winBounds = rawWin
        ? {
            left: typeof rawWin.left === 'number' ? rawWin.left : undefined,
            top: typeof rawWin.top === 'number' ? rawWin.top : undefined,
            width: typeof rawWin.width === 'number' ? rawWin.width : undefined,
            height: typeof rawWin.height === 'number' ? rawWin.height : undefined,
            state: typeof rawWin.state === 'string' ? rawWin.state : undefined,
          }
        : undefined
      entry.resolve({
        ok: Boolean(event.data.ok),
        error,
        ...(winBounds ? { window: winBounds } : {}),
      })
    }
  }
}
