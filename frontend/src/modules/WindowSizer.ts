import { getBrowserZoom } from '../core/CoordinateMapper'
import type {
  LevelData,
  WindowLayoutTarget,
  WindowSettings,
  WindowSizePreset,
} from '../utils/types'

const WINDOW_SETTINGS_KEY = 'btw-window-settings'
const POPUP_CHROME_WIDTH = 16
const POPUP_CHROME_HEIGHT = 42
const FALLBACK_CHROME_WIDTH = 16
const FALLBACK_CHROME_HEIGHT = 76

export const DEFAULT_WINDOW_SETTINGS: WindowSettings = {
  autoFitOnOpen: true,
  sizePreset: 'level',
}

export interface ScreenBounds {
  width: number
  height: number
  availWidth: number
  availHeight: number
  availLeft: number
  availTop: number
}

export interface ChromeMetrics {
  chromeWidth: number
  chromeHeight: number
  toolbarHeight?: number
  measuredInnerWidth?: number
}

export function loadWindowSettings(): WindowSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_WINDOW_SETTINGS }
  try {
    const raw = window.localStorage.getItem(WINDOW_SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_WINDOW_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<WindowSettings>
    const preset = parsed.sizePreset
    const validPreset: WindowSizePreset =
      preset === 'level' || preset === 'standard' || preset === 'compact'
        ? preset
        : DEFAULT_WINDOW_SETTINGS.sizePreset
    return {
      autoFitOnOpen:
        typeof parsed.autoFitOnOpen === 'boolean'
          ? parsed.autoFitOnOpen
          : DEFAULT_WINDOW_SETTINGS.autoFitOnOpen,
      sizePreset: validPreset,
    }
  } catch {
    return { ...DEFAULT_WINDOW_SETTINGS }
  }
}

export function saveWindowSettings(settings: WindowSettings): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(WINDOW_SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function readScreenBounds(): ScreenBounds {
  if (typeof window === 'undefined') {
    return {
      width: 1920,
      height: 1080,
      availWidth: 1920,
      availHeight: 1032,
      availLeft: 0,
      availTop: 0,
    }
  }
  const scr = window.screen as Screen & { availLeft?: number; availTop?: number }
  return {
    width: scr.width || 1280,
    height: scr.height || 720,
    availWidth: scr.availWidth || scr.width || 1280,
    availHeight: scr.availHeight || scr.height || 720,
    availLeft: scr.availLeft ?? 0,
    availTop: scr.availTop ?? 0,
  }
}

export function readChromeMetrics(
  canvas?: HTMLCanvasElement | null,
  forPopup = false,
): ChromeMetrics {
  if (typeof window === 'undefined') {
    return { chromeWidth: POPUP_CHROME_WIDTH, chromeHeight: POPUP_CHROME_HEIGHT }
  }
  const zoom = getBrowserZoom()
  const chromeWidth = forPopup
    ? POPUP_CHROME_WIDTH
    : Math.max(0, Math.round(window.outerWidth - window.innerWidth * zoom)) || FALLBACK_CHROME_WIDTH
  const chromeHeight = forPopup
    ? POPUP_CHROME_HEIGHT
    : Math.max(0, Math.round(window.outerHeight - window.innerHeight * zoom)) || FALLBACK_CHROME_HEIGHT
  const toolbarHeight =
    !forPopup && canvas && canvas.clientHeight > 0
      ? Math.max(0, Math.round((window.innerHeight - canvas.clientHeight) * zoom))
      : undefined
  const measuredInnerWidth = !forPopup ? Math.round(window.innerWidth * zoom) : undefined
  return { chromeWidth, chromeHeight, toolbarHeight, measuredInnerWidth }
}

export function estimateToolbarHeight(canvasWidth: number): number {
  if (canvasWidth >= 980) return 54
  if (canvasWidth >= 520) return 92
  return 128
}

export function getPresetBaseSize(
  preset: WindowSizePreset,
  level: LevelData,
): { width: number; height: number; label: string } {
  if (preset === 'standard') {
    return { width: 760, height: 560, label: '标准适玩尺寸' }
  }
  if (preset === 'compact') {
    return { width: 620, height: 480, label: '紧凑小屏尺寸' }
  }
  const main = level.initialWindows.find((item) => item.id === 'main') ?? level.initialWindows[0]
  return {
    width: level.pool ? 800 : main?.width ?? 640,
    height: main?.height ?? 560,
    label: `关卡 ${level.id} 推荐尺寸`,
  }
}

export function getTargetWindowLayout(
  preset: WindowSizePreset,
  level: LevelData,
  screenBounds: ScreenBounds = readScreenBounds(),
  chrome: ChromeMetrics = { chromeWidth: POPUP_CHROME_WIDTH, chromeHeight: POPUP_CHROME_HEIGHT },
): WindowLayoutTarget {
  const base = getPresetBaseSize(preset, level)
  const maxCanvasWidth = Math.max(360, screenBounds.availWidth - chrome.chromeWidth - 32)
  const canvasWidth = Math.round(clamp(base.width, 360, maxCanvasWidth))
  const estimatedToolbar = estimateToolbarHeight(canvasWidth)
  const toolbarHeight =
    chrome.toolbarHeight !== undefined &&
    (chrome.measuredInnerWidth === undefined || Math.abs(chrome.measuredInnerWidth - canvasWidth) <= 120)
      ? chrome.toolbarHeight
      : chrome.toolbarHeight !== undefined
        ? Math.max(chrome.toolbarHeight, estimatedToolbar)
        : estimatedToolbar
  const maxCanvasHeight = Math.max(
    320,
    screenBounds.availHeight - chrome.chromeHeight - toolbarHeight - 20,
  )
  const canvasHeight = Math.round(clamp(base.height, 320, maxCanvasHeight))
  const innerWidth = canvasWidth
  const innerHeight = canvasHeight + toolbarHeight
  const outerWidth = innerWidth + chrome.chromeWidth
  const outerHeight = innerHeight + chrome.chromeHeight

  const freeX = Math.max(0, screenBounds.availWidth - outerWidth)
  const freeY = Math.max(0, screenBounds.availHeight - outerHeight)
  const left = Math.round(screenBounds.availLeft + Math.min(24, Math.floor(freeX / 2)))
  const top = Math.round(screenBounds.availTop + Math.min(24, Math.floor(freeY / 3)))

  return {
    preset,
    canvasWidth,
    canvasHeight,
    innerWidth,
    innerHeight,
    outerWidth,
    outerHeight,
    left,
    top,
    label: base.label,
  }
}

export function isWindowSizeSuitable(
  canvasSize: { width: number; height: number },
  outerSize: { width: number; height: number },
  screenBounds: ScreenBounds = readScreenBounds(),
): boolean {
  const fullWidth = outerSize.width >= screenBounds.availWidth - 28
  const fullHeight = outerSize.height >= screenBounds.availHeight - 28
  if (fullWidth && fullHeight) return false

  const maxSuitableWidth = Math.max(
    780,
    Math.min(940, Math.round(screenBounds.availWidth * 0.74)),
  )
  if (outerSize.width > maxSuitableWidth || canvasSize.width > maxSuitableWidth) {
    return false
  }
  if (canvasSize.width < 400 || canvasSize.height < 400) return false
  if (screenBounds.availHeight >= 860 && canvasSize.height > 720) return false
  return true
}

export function isResizableWindowContext(): boolean {
  if (typeof window === 'undefined') return false
  const params = new URLSearchParams(window.location.search)
  if (params.get('window') === 'popup') return true
  if (window.opener !== null) return true
  return window.matchMedia?.('(display-mode: standalone)').matches ?? false
}

export function tryResizeCurrentWindow(target: WindowLayoutTarget): boolean {
  if (typeof window === 'undefined') return false
  try {
    window.moveTo(target.left, target.top)
    window.resizeTo(target.outerWidth, target.outerHeight)
    return true
  } catch {
    return false
  }
}

export function refinePopupCanvasHeight(
  targetCanvasHeight: number,
  canvas?: HTMLCanvasElement | null,
): void {
  if (typeof window === 'undefined' || !canvas || canvas.clientHeight <= 0) return
  const delta = Math.round(targetCanvasHeight - canvas.clientHeight * getBrowserZoom())
  if (Math.abs(delta) <= 4) return
  const bounds = readScreenBounds()
  const nextOuterHeight = clamp(window.outerHeight + delta, 360, bounds.availHeight - 12)
  const appliedDelta = Math.round(nextOuterHeight - window.outerHeight)
  if (Math.abs(appliedDelta) <= 2) return
  try {
    window.resizeBy(0, appliedDelta)
  } catch {
    // Ignore browser resize restrictions.
  }
}

export function openPlayablePopupWindow(
  target: WindowLayoutTarget,
  levelId: number,
  muted: boolean,
): Window | null {
  if (typeof window === 'undefined') return null
  const url = new URL(window.location.href)
  url.search = ''
  url.searchParams.set('window', 'popup')
  url.searchParams.set('level', String(levelId))
  url.searchParams.set('muted', muted ? '1' : '0')
  const features =
    `popup=yes,width=${target.innerWidth},height=${target.innerHeight},` +
    `left=${target.left},top=${target.top}`
  return window.open(url.toString(), 'btw-play-window', features)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}
