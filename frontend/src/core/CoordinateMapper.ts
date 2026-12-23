import type { GameWindow, Point, Rect } from '../utils/types'

export interface ScreenPoint {
  canvasX: number
  canvasY: number
  isVisible: boolean
}

export interface BrowserViewportMetrics {
  outerWidth: number
  innerWidth: number
  outerHeight: number
  innerHeight: number
  screenX: number
  screenY: number
  screenWidth?: number
  screenHeight?: number
  isFullscreen?: boolean
  isPopup?: boolean
  isWindows?: boolean
  isEdge?: boolean
  dpr?: number
  visualViewportScale?: number
  visualOffsetLeft?: number
  visualOffsetTop?: number
}

const ZOOM_PRESETS = [
  0.25,
  1 / 3,
  0.5,
  2 / 3,
  0.75,
  0.8,
  0.9,
  1,
  1.1,
  1.25,
  1.5,
  1.75,
  2,
  2.5,
  3,
] as const

function snapBrowserZoom(raw: number): number {
  for (const preset of ZOOM_PRESETS) {
    if (Math.abs(raw - preset) <= 0.014) return preset
  }
  return raw
}

function detectWindows(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Win/i.test(navigator.platform || navigator.userAgent || '')
}

function detectEdge(): boolean {
  if (typeof navigator === 'undefined') return false
  return /\bEdg\//i.test(navigator.userAgent || '')
}

function readMetricsFromWindow(): BrowserViewportMetrics {
  const search = new URLSearchParams(window.location.search)
  const vv = window.visualViewport
  return {
    outerWidth: window.outerWidth,
    innerWidth: window.innerWidth,
    outerHeight: window.outerHeight,
    innerHeight: window.innerHeight,
    screenX: window.screenX,
    screenY: window.screenY,
    screenWidth: window.screen?.width,
    screenHeight: window.screen?.height,
    isFullscreen: typeof document !== 'undefined' && Boolean(document.fullscreenElement),
    isPopup:
      window.opener !== null ||
      search.get('window') === 'popup' ||
      search.get('role') === 'viewport',
    isWindows: detectWindows(),
    isEdge: detectEdge(),
    dpr: window.devicePixelRatio || 1,
    visualViewportScale: vv?.scale ?? 1,
    visualOffsetLeft: vv?.offsetLeft ?? 0,
    visualOffsetTop: vv?.offsetTop ?? 0,
  }
}

export function getBrowserZoom(metrics?: BrowserViewportMetrics): number {
  if (!metrics && typeof window === 'undefined') return 1
  const m = metrics ?? readMetricsFromWindow()
  if (!m.outerWidth || !m.innerWidth || !m.outerHeight || !m.innerHeight) return 1

  const isFullscreen =
    Boolean(m.isFullscreen) ||
    (Boolean(m.screenWidth) &&
      Boolean(m.screenHeight) &&
      m.outerWidth === m.screenWidth &&
      m.outerHeight === m.screenHeight)
  const frameW =
    !isFullscreen && (m.isWindows ?? false)
      ? !m.isPopup && (m.isEdge ?? false)
        ? 24
        : 16
      : 0
  const diffW = m.outerWidth - m.innerWidth

  if (diffW < 0) {
    const clientDipW = Math.max(1, m.outerWidth - frameW)
    const zoom = clientDipW / m.innerWidth
    if (zoom >= 0.25 && zoom <= 0.99) return Math.min(0.99, snapBrowserZoom(zoom))
  }

  if (diffW > frameW + 8) {
    const clientDipW = Math.max(1, m.outerWidth - frameW)
    const zx = clientDipW / m.innerWidth
    // Normal tabbed windows vary from ~68px (minimal) to ~140px (bookmarks + infobar).
    const chromeMin = isFullscreen ? 0 : m.isPopup ? 24 : 68
    const chromeMax = isFullscreen ? 0 : m.isPopup ? 56 : 140
    const dipHMin = m.outerHeight - chromeMax
    const dipHMax = m.outerHeight - chromeMin
    if (dipHMax > 80) {
      const zyMin = Math.max(0.5, dipHMin) / m.innerHeight
      const zyMax = dipHMax / m.innerHeight
      // Guard against Edge sidebar (~44px) or rounded frame on a normal window at 100% zoom mimicking 104-109%.
      const sidebarGuard = !m.isPopup && diffW > 32 && zx < 1.095
      if (!sidebarGuard && zx >= 1.04 && zyMax >= 1.04 && zx >= zyMin - 0.015 && zx <= zyMax + 0.015) {
        return snapBrowserZoom(zx)
      }
    }
  }

  return 1
}

export function computeBrowserViewport(
  windowId: string,
  m: BrowserViewportMetrics,
  rect?: { left: number; top: number; width: number; height: number } | null,
  zoomOverride?: number | null,
): GameWindow {
  const zoom =
    zoomOverride && Number.isFinite(zoomOverride) && zoomOverride >= 0.25 && zoomOverride <= 4
      ? zoomOverride
      : getBrowserZoom(m)
  const isFullscreen =
    Boolean(m.isFullscreen) ||
    (Boolean(m.screenWidth) &&
      Boolean(m.screenHeight) &&
      m.outerWidth === m.screenWidth &&
      m.outerHeight === m.screenHeight)
  const isWindows = m.isWindows ?? false
  const rawBorder = (m.outerWidth - m.innerWidth * zoom) / 2
  const fallbackWindowsBorder = !m.isPopup && (m.isEdge ?? false) ? 12 : 8
  const border = isFullscreen
    ? 0
    : isWindows
      ? rawBorder >= 4 && rawBorder <= 16
        ? rawBorder
        : fallbackWindowsBorder
      : Math.min(16, Math.max(0, rawBorder))
  const topChrome = Math.max(0, m.outerHeight - m.innerHeight * zoom - border)
  const vvX = (m.visualOffsetLeft ?? 0) * zoom
  const vvY = (m.visualOffsetTop ?? 0) * zoom
  const offsetX = (rect ? rect.left * zoom : 0) + vvX
  const offsetY = (rect ? rect.top * zoom : 0) + vvY
  const widthCss = rect && rect.width > 0 ? rect.width : m.innerWidth
  const heightCss = rect && rect.height > 0 ? rect.height : m.innerHeight

  return {
    id: windowId,
    screenX: Math.round(m.screenX + border + offsetX),
    screenY: Math.round(m.screenY + topChrome + offsetY),
    width: Math.round(widthCss * zoom),
    height: Math.round(heightCss * zoom),
  }
}

export function getBrowserViewport(
  windowId = 'main',
  canvas?: HTMLCanvasElement | null,
  zoomOverride?: number | null,
): GameWindow {
  if (typeof window === 'undefined') {
    return { id: windowId, screenX: 0, screenY: 0, width: 1, height: 1 }
  }
  const rect = canvas?.getBoundingClientRect()
  return computeBrowserViewport(windowId, readMetricsFromWindow(), rect, zoomOverride)
}

export class CoordinateMapper {
  readonly width: number
  readonly height: number
  readonly scale: number
  private readonly windowRect: GameWindow

  constructor(
    windowRect: GameWindow,
    width = windowRect.width,
    height = windowRect.height,
    scale = 1,
  ) {
    this.windowRect = windowRect
    this.width = width
    this.height = height
    this.scale = scale
  }

  worldToScreen(point: Point, windowRect = this.windowRect): ScreenPoint {
    const canvasX = point.x - windowRect.screenX
    const canvasY = point.y - windowRect.screenY
    return {
      canvasX,
      canvasY,
      isVisible:
        canvasX >= 0 &&
        canvasX < windowRect.width &&
        canvasY >= 0 &&
        canvasY < windowRect.height,
    }
  }

  screenToWorld(point: Point, windowRect = this.windowRect): Point {
    return {
      x: point.x + windowRect.screenX,
      y: point.y + windowRect.screenY,
    }
  }

  worldToCanvas(point: Point): Point {
    const screenPoint = this.worldToScreen(point)
    return {
      x: screenPoint.canvasX * this.scale,
      y: screenPoint.canvasY * this.scale,
    }
  }

  isRectVisible(rect: Rect): boolean {
    const point = this.worldToCanvas(rect)
    return (
      point.x < this.width &&
      point.x + rect.w * this.scale > 0 &&
      point.y < this.height &&
      point.y + rect.h * this.scale > 0
    )
  }

  static fitLevel(worldWidth: number, worldHeight: number, width: number, height: number, maxScale = 1): CoordinateMapper {
    const scale = Math.min(maxScale, width / worldWidth, height / worldHeight)
    const viewWidth = width / scale
    const viewHeight = height / scale
    return new CoordinateMapper({
      id: 'main',
      screenX: (worldWidth - viewWidth) / 2,
      screenY: (worldHeight - viewHeight) / 2,
      width: viewWidth,
      height: viewHeight,
    }, width, height, scale)
  }

  static rectIntersection(first: GameWindow, second: GameWindow): Rect | null {
    const x = Math.max(first.screenX, second.screenX)
    const y = Math.max(first.screenY, second.screenY)
    const right = Math.min(
      first.screenX + first.width,
      second.screenX + second.width,
    )
    const bottom = Math.min(
      first.screenY + first.height,
      second.screenY + second.height,
    )

    if (x >= right || y >= bottom) return null
    return { x, y, w: right - x, h: bottom - y }
  }
}
