import type { CSSProperties } from 'vue'
import { MIN_WINDOW_WIDTH } from '../utils/constants'
import type { GameWindow, SnapGuide } from '../utils/types'
import { clampWindowToHost } from './WindowSnapping'

export function windowsChanged(
  previous: readonly GameWindow[],
  current: readonly GameWindow[],
): boolean {
  if (previous.length !== current.length) return true
  return current.some((win, idx) => {
    const prev = previous[idx]
    return (
      !prev ||
      prev.id !== win.id ||
      prev.screenX !== win.screenX ||
      prev.screenY !== win.screenY ||
      prev.width !== win.width ||
      prev.height !== win.height
    )
  })
}

export function getSnapGuideStyle(
  guide: SnapGuide,
  stageRect: GameWindow,
  scale: number,
): CSSProperties {
  if (guide.axis === 'x') {
    return {
      left: `${(guide.pos - stageRect.screenX) * scale}px`,
      top: `${(guide.start - stageRect.screenY) * scale}px`,
      width: '2px',
      height: `${Math.max(4, (guide.end - guide.start) * scale)}px`,
    }
  }
  return {
    left: `${(guide.start - stageRect.screenX) * scale}px`,
    top: `${(guide.pos - stageRect.screenY) * scale}px`,
    width: `${Math.max(4, (guide.end - guide.start) * scale)}px`,
    height: '2px',
  }
}

export interface WindowNudgeLimits {
  minWidth?: number
  minHeight?: number
  maxWidth?: number
  maxHeight?: number
}

export function nudgeWindowByKey(
  key: string,
  windowRect: GameWindow,
  stageRect: GameWindow,
  minWidth: number | undefined,
  scale: number,
  limits?: WindowNudgeLimits,
  resize = false,
): { next: GameWindow; label: string } | null {
  const step = 15 / Math.max(0.2, scale)
  const moveDelta: Record<string, [number, number, string]> = {
    ArrowLeft: [-step, 0, resize ? '缩窄' : '左移'],
    ArrowRight: [step, 0, resize ? '加宽' : '右移'],
    ArrowUp: [0, -step, resize ? '变矮' : '上移'],
    ArrowDown: [0, step, resize ? '拉高' : '下移'],
  }
  const hit = moveDelta[key]
  if (!hit) return null
  const candidate: GameWindow = resize
    ? {
        ...windowRect,
        width: windowRect.width + hit[0],
        height: windowRect.height + hit[1],
      }
    : {
        ...windowRect,
        screenX: windowRect.screenX + hit[0],
        screenY: windowRect.screenY + hit[1],
      }
  return {
    next: clampWindowToHost(candidate, {
      host: stageRect,
      minWidth: limits?.minWidth ?? minWidth ?? MIN_WINDOW_WIDTH,
      minHeight: limits?.minHeight,
      maxWidth: limits?.maxWidth,
      maxHeight: limits?.maxHeight,
      scale,
    }),
    label: hit[2],
  }
}
