import {
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  SNAP_THRESHOLD_PX,
  TITLEBAR_HEIGHT,
} from '../utils/constants'
import type { GameWindow, SnapGuide } from '../utils/types'

export interface ClampBounds {
  host: GameWindow
  minWidth?: number
  minHeight?: number
  maxWidth?: number
  maxHeight?: number
  scale?: number
}

export interface SnapResult {
  snapped: GameWindow
  guides: SnapGuide[]
}

export function clampWindowToHost(
  candidate: GameWindow,
  bounds: ClampBounds,
): GameWindow {
  const scale = Math.max(0.01, bounds.scale ?? 1)
  const hostMaxWidth = Math.max(1, bounds.host.width / scale)
  const hostMaxHeight = Math.max(1, (bounds.host.height - TITLEBAR_HEIGHT) / scale)
  const maxWidth = bounds.maxWidth !== undefined
    ? Math.max(1, Math.min(bounds.maxWidth, hostMaxWidth))
    : hostMaxWidth
  const maxHeight = bounds.maxHeight !== undefined
    ? Math.max(1, Math.min(bounds.maxHeight, hostMaxHeight))
    : hostMaxHeight
  const minWidth = Math.min(bounds.minWidth ?? MIN_WINDOW_WIDTH, maxWidth)
  const minHeight = Math.min(bounds.minHeight ?? MIN_WINDOW_HEIGHT, maxHeight)

  const width = clamp(candidate.width, minWidth, maxWidth)
  const height = clamp(candidate.height, minHeight, maxHeight)
  const screenX = clamp(
    candidate.screenX,
    bounds.host.screenX,
    bounds.host.screenX + hostMaxWidth - width,
  )
  const screenY = clamp(
    candidate.screenY,
    bounds.host.screenY,
    bounds.host.screenY + hostMaxHeight - height,
  )

  return { id: candidate.id, screenX, screenY, width, height }
}

export function computeWindowSnap(
  candidate: GameWindow,
  others: readonly GameWindow[],
  mode: 'move' | 'width' | 'height' | 'resize',
  bounds: ClampBounds,
): SnapResult {
  const next = { ...candidate }
  const guides: SnapGuide[] = []
  let bestDx = SNAP_THRESHOLD_PX + 1
  let bestDy = SNAP_THRESHOLD_PX + 1
  let bestXGuide: SnapGuide | null = null
  let bestYGuide: SnapGuide | null = null

  for (const other of others) {
    if (other.id === candidate.id) continue
    const xEdges = [
      { target: other.screenX, from: candidate.screenX, set: 'left' as const },
      { target: other.screenX + other.width, from: candidate.screenX, set: 'left' as const },
      { target: other.screenX, from: candidate.screenX + candidate.width, set: 'right' as const },
      {
        target: other.screenX + other.width,
        from: candidate.screenX + candidate.width,
        set: 'right' as const,
      },
    ]
    for (const edge of xEdges) {
      const dist = Math.abs(edge.target - edge.from)
      if (dist > SNAP_THRESHOLD_PX || dist >= bestDx) continue
      if (mode === 'height') continue
      bestDx = dist
      if (edge.set === 'left' && mode === 'move') {
        next.screenX = edge.target
      } else if (edge.set === 'right' && mode === 'move') {
        next.screenX = edge.target - next.width
      } else if (edge.set === 'right') {
        next.width = edge.target - next.screenX
      }
      bestXGuide = {
        axis: 'x',
        pos: edge.target,
        start: Math.min(candidate.screenY, other.screenY),
        end: Math.max(candidate.screenY + candidate.height, other.screenY + other.height),
      }
    }

    const yEdges = [
      { target: other.screenY, from: candidate.screenY, set: 'top' as const },
      { target: other.screenY + other.height, from: candidate.screenY, set: 'top' as const },
      { target: other.screenY, from: candidate.screenY + candidate.height, set: 'bottom' as const },
      {
        target: other.screenY + other.height,
        from: candidate.screenY + candidate.height,
        set: 'bottom' as const,
      },
    ]
    for (const edge of yEdges) {
      const dist = Math.abs(edge.target - edge.from)
      if (dist > SNAP_THRESHOLD_PX || dist >= bestDy) continue
      if (mode === 'width') continue
      bestDy = dist
      if (edge.set === 'top' && mode === 'move') {
        next.screenY = edge.target
      } else if (edge.set === 'bottom' && mode === 'move') {
        next.screenY = edge.target - next.height
      } else if (edge.set === 'bottom') {
        next.height = edge.target - next.screenY
      }
      bestYGuide = {
        axis: 'y',
        pos: edge.target,
        start: Math.min(candidate.screenX, other.screenX),
        end: Math.max(candidate.screenX + candidate.width, other.screenX + other.width),
      }
    }
  }

  if (bestXGuide) guides.push(bestXGuide)
  if (bestYGuide) guides.push(bestYGuide)
  return {
    snapped: clampWindowToHost(next, bounds),
    guides,
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}
