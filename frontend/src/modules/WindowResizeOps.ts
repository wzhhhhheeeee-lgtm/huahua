import { getBrowserZoom } from '../core/CoordinateMapper'
import type { WindowLayoutTarget, WindowSettings } from '../utils/types'
import {
  computeRefinedBounds,
  toBoundsPayload,
  type WindowExtensionBridge,
  type WindowResizeResult,
} from './WindowExtensionBridge'
import {
  isWindowSizeSuitable,
  readScreenBounds,
  refinePopupCanvasHeight,
  tryResizeCurrentWindow,
} from './WindowSizer'

export interface StartupWindowFitCallbacks {
  onPromptChange: (open: boolean) => void
  onHandedOffChange: (handedOff: boolean) => void
  onTargetChange: (target: WindowLayoutTarget) => void
  onSettingsChange: (settings: WindowSettings) => void
  onCanResizeChange?: (canResize: boolean) => void
  onExtensionChange?: (connected: boolean) => void
  onExtensionGuideChange?: (open: boolean) => void
  onAutoApplied?: () => void
  onAfterResize?: (repositionTool: boolean) => void
  onSyncWorldOrigin?: () => void
  onBrowserMinWidthClamped?: (clampedOuterWidth: number) => void
  onToast: (message: string) => void
  onSuspendHost: () => void
  onResumeHost: () => void
  onRepositionTool: () => void
}

export function formatFitToast(
  mode: 'auto' | 'manual' | 'extension-auto' | 'extension-manual',
  target: WindowLayoutTarget,
): string {
  const labels = {
    auto: '已自动调整为适玩窗口',
    manual: '已调整为适玩窗口',
    'extension-auto': '已自动调整浏览器为适玩窗口',
    'extension-manual': '已直接调整浏览器为适玩窗口',
  } as const
  return `${labels[mode]} (${target.canvasWidth}×${target.canvasHeight})`
}

export function isPopupUrl(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('window') === 'popup'
}

export function isDomWindowSuitable(canvas?: HTMLCanvasElement | null): boolean {
  const zoom = getBrowserZoom()
  const canvasSize = {
    width: Math.round((canvas?.clientWidth || window.innerWidth) * zoom),
    height: Math.round((canvas?.clientHeight || window.innerHeight) * zoom),
  }
  const outerSize = { width: window.outerWidth, height: window.outerHeight }
  return isWindowSizeSuitable(canvasSize, outerSize, readScreenBounds())
}

export function isCloseToTargetSize(
  target: WindowLayoutTarget,
  canvas: HTMLCanvasElement | null | undefined,
): boolean {
  if (typeof window === 'undefined') return false
  const zoom = getBrowserZoom()
  const currentW = Math.round((canvas?.clientWidth ?? window.innerWidth) * zoom)
  const currentH = Math.round((canvas?.clientHeight ?? window.innerHeight) * zoom)
  return (
    Math.abs(currentW - target.canvasWidth) <= 24 &&
    Math.abs(currentH - target.canvasHeight) <= 24
  )
}

export async function resizeWindowWithBridge(
  bridge: WindowExtensionBridge,
  target: WindowLayoutTarget,
): Promise<boolean> {
  const res = await bridge.resizeWindow(toBoundsPayload(target))
  return res.ok
}

export function resizeWindowBoundsWithBridge(
  bridge: WindowExtensionBridge,
  target: WindowLayoutTarget,
): Promise<WindowResizeResult> {
  return bridge.resizeWindow(toBoundsPayload(target))
}

export async function refineResizedWindow(
  target: WindowLayoutTarget,
  canvas: HTMLCanvasElement | null,
  nativeResizable: boolean,
  extensionConnected: boolean,
  bridge: WindowExtensionBridge,
): Promise<void> {
  if (nativeResizable) {
    refinePopupCanvasHeight(target.canvasHeight, canvas)
    return
  }
  if (!extensionConnected) return
  const bounds = computeRefinedBounds(target, canvas, readScreenBounds())
  if (bounds) await bridge.resizeWindow(bounds)
}

export function probeNativeStartupResize(
  target: WindowLayoutTarget,
  canvas: HTMLCanvasElement | null,
  onSuccess: () => void,
  onBlocked: () => void,
): number {
  const beforeW = window.outerWidth
  const beforeH = window.outerHeight
  tryResizeCurrentWindow(target)
  return window.setTimeout(() => {
    const resized =
      Math.abs(window.outerWidth - beforeW) > 10 ||
      Math.abs(window.outerHeight - beforeH) > 10
    if (!resized) {
      onBlocked()
      return
    }
    refinePopupCanvasHeight(target.canvasHeight, canvas)
    onSuccess()
  }, 170)
}

export function startNativeProbe(
  target: WindowLayoutTarget,
  canvas: HTMLCanvasElement | null,
  callbacks: Pick<StartupWindowFitCallbacks, 'onCanResizeChange' | 'onPromptChange' | 'onToast'>,
  onConfirmed: () => void,
  isFs: () => boolean,
  clearTimer: () => void,
): number {
  return probeNativeStartupResize(
    target,
    canvas,
    () => {
      clearTimer()
      onConfirmed()
      callbacks.onCanResizeChange?.(true)
      callbacks.onPromptChange(false)
      callbacks.onToast(formatFitToast('auto', target))
    },
    () => {
      clearTimer()
      if (!isFs()) callbacks.onPromptChange(true)
    },
  )
}
