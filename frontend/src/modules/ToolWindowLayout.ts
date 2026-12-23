import { getBrowserViewport } from '../core/CoordinateMapper'
import type { GameState } from '../core/GameState'
import { TOOL_WINDOW_SIZE } from '../utils/constants'
import type { GameWindow, VirtualModeReason } from '../utils/types'

export function toWorldWindowRect(
  windowRect: GameWindow,
  origin: { x: number; y: number },
  id = windowRect.id,
): GameWindow {
  return {
    id,
    screenX: windowRect.screenX - origin.x,
    screenY: windowRect.screenY - origin.y,
    width: windowRect.width,
    height: windowRect.height,
  }
}

export function sameWindowRect(first: GameWindow, second: GameWindow): boolean {
  return (
    first.screenX === second.screenX &&
    first.screenY === second.screenY &&
    first.width === second.width &&
    first.height === second.height
  )
}

export function virtualModeReasonToast(reason: VirtualModeReason): string {
  if (reason === 'window_closed') return '工具窗已关闭，已切换为虚拟模式'
  if (reason === 'fullscreen') return '全屏未还原，已自动切换为虚拟模式'
  if (reason === 'popup_blocked') return '工具窗弹窗被浏览器拦截，已切换虚拟模式'
  return '已切换虚拟窗口，角色状态保持不变'
}

export interface ToolWindowLayout {
  width: number
  height: number
  left: number
  top: number
}

/**
 * Physical popups stay compact: level initial windows describe the virtual
 * layout and can be much larger than a comfortable side window. The player
 * can still resize the real browser window after it opens.
 */
export function getCompactToolSize(initialTool?: GameWindow): { width: number; height: number } {
  return {
    width: Math.min(initialTool?.width ?? TOOL_WINDOW_SIZE, TOOL_WINDOW_SIZE),
    height: Math.min(initialTool?.height ?? TOOL_WINDOW_SIZE, TOOL_WINDOW_SIZE),
  }
}

export function getToolWindowLayout(
  state: GameState,
  canvas?: HTMLCanvasElement | null,
): ToolWindowLayout {
  const initialTool = state.level.initialWindows.find((item) => item.id !== 'main')
  const availWidth = window.screen.availWidth || 1280
  const availHeight = window.screen.availHeight || 720
  const availLeft = (window.screen as Screen & { availLeft?: number }).availLeft ?? 0
  const availTop = (window.screen as Screen & { availTop?: number }).availTop ?? 0

  const mainViewport = getBrowserViewport('main', canvas)
  const compact = getCompactToolSize(initialTool)
  const rawWidth = compact.width
  const rawHeight = compact.height
  const rightRoom = availLeft + availWidth - (mainViewport.screenX + mainViewport.width + 64)
  const fitBeside = !state.level.xray && !state.level.loop && rightRoom >= 320
  const width = fitBeside
    ? Math.min(rawWidth, rightRoom)
    : Math.min(rawWidth, Math.max(300, Math.round(availWidth * 0.48)))
  const height = Math.min(rawHeight, Math.max(260, availHeight - 80))

  const popupTopChrome = 38
  let rawLeft = state.level.pool
    ? mainViewport.screenX + mainViewport.width + 16
    : mainViewport.screenX + mainViewport.width + 64
  let rawTop = mainViewport.screenY - popupTopChrome

  if (state.level.xray && initialTool) {
    rawLeft = mainViewport.screenX + mainViewport.width - Math.round(width * 0.35)
    rawTop = mainViewport.screenY + Math.max(120, mainViewport.height - height) - popupTopChrome
  } else if (state.level.loop && initialTool) {
    rawLeft = mainViewport.screenX + mainViewport.width + 16
    rawTop = mainViewport.screenY + Math.max(40, mainViewport.height - height) - popupTopChrome
  }

  const left = Math.max(availLeft, Math.min(rawLeft, availLeft + availWidth - width))
  const top = Math.max(availTop, Math.min(rawTop, availTop + availHeight - height))
  return { width, height, left, top }
}

export function openToolPopup(
  state: GameState,
  canvas?: HTMLCanvasElement | null,
): Window | null {
  const url = new URL(window.location.href)
  url.search = '?role=viewport'
  const layout = getToolWindowLayout(state, canvas)
  return window.open(
    url.toString(),
    'game-tool',
    `popup=yes,width=${layout.width},height=${layout.height},` +
      `left=${Math.round(layout.left)},top=${Math.round(layout.top)}`,
  )
}

export function repositionToolPopup(
  popup: Window,
  state: GameState,
  canvas?: HTMLCanvasElement | null,
): void {
  const layout = getToolWindowLayout(state, canvas)
  try {
    popup.resizeTo(layout.width, layout.height)
    popup.moveTo(Math.round(layout.left), Math.round(layout.top))
  } catch {
    // Ignore browser restrictions on popup repositioning.
  }
}
