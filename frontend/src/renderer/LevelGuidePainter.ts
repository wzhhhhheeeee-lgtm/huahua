import type { CoordinateMapper } from '../core/CoordinateMapper'
import type { GameState } from '../core/GameState'
import { getActiveLevelPlatforms } from '../core/LevelRules'
import { WATER_PISTON_Y } from '../levels/level2'
import type { Point } from '../utils/types'

const TARGET_WATER_Y = 258

export function drawLevelGuides(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  selfId: string,
): void {
  const now = Date.now()
  if (state.level.stitch && !state.levelRuntime.checkpointReached) {
    drawStitchGuides(context, state, mapper, now)
  }
  if (state.level.pool && !state.player.hasKey) {
    drawWaterGuides(context, state, mapper, now)
  }
  if (state.level.xray && !state.player.hasKey && (!state.level.pool || state.levelRuntime.checkpointReached)) {
    drawXrayGuides(context, state, mapper, selfId, now)
  }
  if (state.level.loop && state.player.hasKey) {
    drawFoldGuides(context, state, mapper, selfId, now)
  }
}

function drawStitchGuides(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  now: number,
): void {
  const stitch = state.level.stitch
  if (!stitch || state.levelRuntime.stitchActive) return
  const main = state.windows.find((item) => item.id === 'main')
  const tool = state.windows.find((item) => item.id !== 'main')
  const pulse = 0.48 + 0.42 * Math.sin(now / 180)
  if (main) {
    drawChevrons(
      context,
      mapper,
      { x: main.screenX + main.width - 34, y: stitch.bridgeY - 26 },
      1,
      0,
      '#2ee59d',
      pulse,
    )
  }
  if (tool) {
    drawChevrons(
      context,
      mapper,
      { x: tool.screenX + 34, y: stitch.bridgeY - 26 },
      -1,
      0,
      '#f472b6',
      pulse,
    )
  }
}

function drawWaterGuides(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  now: number,
): void {
  const bounds = state.levelRuntime.waterBounds ?? state.level.pool
  if (!bounds || !mapper.isRectVisible(bounds)) return
  const draining = state.levelRuntime.checkpointReached
  const targetY = draining ? state.level.xray?.minWaterSurfaceY ?? TARGET_WATER_Y : TARGET_WATER_Y
  const reached = draining ? state.levelRuntime.waterLevel >= targetY : state.levelRuntime.waterLevel <= targetY + 12
  const left = mapper.worldToCanvas({ x: bounds.x, y: targetY })
  const right = mapper.worldToCanvas({ x: bounds.x + bounds.w, y: targetY })
  const pool = state.level.pool

  context.save()
  context.setLineDash([5, 4])
  context.strokeStyle = reached ? '#2ee59d' : 'rgba(125, 211, 252, 0.85)'
  context.lineWidth = 1.5
  context.beginPath()
  context.moveTo(left.x, left.y)
  context.lineTo(right.x, right.y)
  context.stroke()
  if (!draining && pool) {
    const pistonY = pool.pistonY ?? WATER_PISTON_Y
    const inlet = mapper.worldToCanvas({ x: pool.x + 100, y: pistonY })
    const end = mapper.worldToCanvas({ x: pool.x + pool.w, y: pistonY })
    context.strokeStyle = '#38bdf8'
    context.beginPath()
    context.moveTo(inlet.x, inlet.y)
    context.lineTo(end.x, end.y)
    context.stroke()
  }
  context.restore()

  if (draining || reached) return
  const pulse = 0.5 + 0.42 * Math.sin(now / 180)
  const arrowY = Math.min(bounds.y + bounds.h - 30, state.levelRuntime.waterLevel - 20)
  drawChevrons(context, mapper, { x: bounds.x + bounds.w - 18, y: arrowY }, -1, 0, '#38bdf8', pulse)
  drawChevrons(
    context,
    mapper,
    { x: bounds.x + bounds.w * 0.5, y: state.levelRuntime.waterLevel - 26 },
    0,
    -1,
    '#38bdf8',
    pulse,
  )
}

function drawXrayGuides(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  selfId: string,
  now: number,
): void {
  const hidden = state.level.hiddenPlatforms?.find(platform => state.player.x < platform.x + platform.w)
  if (!hidden || getActiveLevelPlatforms(state.level, state.levelRuntime).includes(hidden)) return
  const pulse = 0.45 + 0.42 * Math.sin(now / 190)

  if (mapper.isRectVisible(hidden)) {
    const p = mapper.worldToCanvas(hidden)
    const pad = 8 * mapper.scale
    context.save()
    context.strokeStyle = `rgba(251, 191, 36, ${pulse})`
    context.lineWidth = Math.max(1.5, 2 * mapper.scale)
    drawCornerBrackets(
      context,
      p.x - pad,
      p.y - pad,
      hidden.w * mapper.scale + pad * 2,
      hidden.h * mapper.scale + pad * 2,
      14 * mapper.scale,
    )
    context.restore()
  }

  if (selfId === 'main') return
  const tool = state.windows.find((item) => item.id === selfId)
  if (!tool) return
  const dx = hidden.x + hidden.w / 2 - (tool.screenX + tool.width / 2)
  const dy = hidden.y + hidden.h / 2 - (tool.screenY + tool.height / 2)
  const len = Math.hypot(dx, dy)
  if (len <= 40) return
  drawChevrons(
    context,
    mapper,
    { x: tool.screenX + tool.width / 2 + (dx / len) * 40, y: tool.screenY + tool.height / 2 + (dy / len) * 40 },
    dx / len,
    dy / len,
    '#fbbf24',
    pulse,
  )
}

function drawFoldGuides(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  selfId: string,
  now: number,
): void {
  const main = state.windows.find((item) => item.id === 'main')
  const tool = state.windows.find((item) => item.id !== 'main')
  if (!main) return
  const pulse = 0.48 + 0.42 * Math.sin(now / 170)
  const shaftX = state.level.loop?.shaftX ?? state.level.portal.x
  const runtime = state.levelRuntime

  if (!runtime.loopActive) {
    drawChevrons(context, mapper, { x: shaftX, y: main.screenY + main.height }, 0, 1, '#f472b6', pulse)
    if (tool && selfId !== 'main') {
      drawChevrons(
        context,
        mapper,
        { x: tool.screenX + tool.width / 2, y: tool.screenY + tool.height * 0.52 },
        0,
        -1,
        '#f472b6',
        pulse,
      )
    }
    return
  }

  const bottom = tool ? tool.screenY + tool.height : main.screenY + main.height
  const top = state.level.portal.y
  const color = runtime.loopFountainActive ? '#e0faff' : '#7dd3fc'
  for (const ratio of [0.92, 0.62, 0.3]) {
    drawChevrons(context, mapper, { x: shaftX, y: top + (bottom - top) * ratio }, 0, -1, color, pulse)
  }
}

function drawChevrons(
  context: CanvasRenderingContext2D,
  mapper: CoordinateMapper,
  origin: Point,
  dirX: number,
  dirY: number,
  color: string,
  alpha: number,
): void {
  const len = Math.hypot(dirX, dirY) || 1
  const ux = dirX / len
  const uy = dirY / len
  const px = -uy
  const py = ux
  const size = 9 * mapper.scale
  const step = 12 * mapper.scale
  const p = mapper.worldToCanvas(origin)

  context.save()
  context.globalAlpha = alpha
  context.strokeStyle = color
  context.lineWidth = Math.max(1.5, 2.2 * mapper.scale)
  for (const offset of [-0.5, 0.5]) {
    const cx = p.x + ux * step * offset
    const cy = p.y + uy * step * offset
    context.beginPath()
    context.moveTo(cx - ux * size + px * size, cy - uy * size + py * size)
    context.lineTo(cx, cy)
    context.lineTo(cx - ux * size - px * size, cy - uy * size - py * size)
    context.stroke()
  }
  context.restore()
}

function drawCornerBrackets(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  arm: number,
): void {
  context.beginPath()
  context.moveTo(x, y + arm); context.lineTo(x, y); context.lineTo(x + arm, y)
  context.moveTo(x + w - arm, y); context.lineTo(x + w, y); context.lineTo(x + w, y + arm)
  context.moveTo(x + w, y + h - arm); context.lineTo(x + w, y + h); context.lineTo(x + w - arm, y + h)
  context.moveTo(x + arm, y + h); context.lineTo(x, y + h); context.lineTo(x, y + h - arm)
  context.stroke()
}
