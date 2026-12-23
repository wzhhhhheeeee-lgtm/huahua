import type { CoordinateMapper } from '../core/CoordinateMapper'
import type { GameState } from '../core/GameState'
import { getActiveLevelPlatforms } from '../core/LevelRules'
import { LIGHTHOUSE_LAMP } from '../levels/level1'
import type { Rect, SnapGuide } from '../utils/types'
import { drawEffectTexture } from './ParticlePainter'

export function drawWaterTank(
  context: CanvasRenderingContext2D,
  waterLevel: number,
  bounds: Rect,
  mapper: CoordinateMapper,
  reducedMotion: boolean,
): void {
  if (!mapper.isRectVisible(bounds)) return
  const point = mapper.worldToCanvas(bounds)
  const tankW = bounds.w * mapper.scale
  const tankH = bounds.h * mapper.scale
  const poolBottom = bounds.y + bounds.h
  const fluidTop = Math.max(bounds.y, Math.min(poolBottom, waterLevel))
  const surfacePoint = mapper.worldToCanvas({ x: bounds.x, y: fluidTop })
  const fluidHeight = Math.max(0, (poolBottom - fluidTop) * mapper.scale)

  // Translucent vat backdrop and calibrated ruler ticks
  context.fillStyle = 'rgba(12, 24, 52, 0.42)'
  context.fillRect(point.x, point.y, tankW, tankH)

  if (fluidHeight > 0) {
    const gradient = context.createLinearGradient(0, surfacePoint.y, 0, surfacePoint.y + fluidHeight)
    gradient.addColorStop(0, 'rgba(56, 189, 248, 0.46)')
    gradient.addColorStop(1, 'rgba(14, 116, 144, 0.68)')
    context.fillStyle = gradient
    context.fillRect(surfacePoint.x, surfacePoint.y, tankW, fluidHeight)

    const time = reducedMotion ? 0 : Date.now() / 310
    const step = Math.max(3, 5 * mapper.scale)
    for (let x = 0; x < tankW; x += step) {
      const worldX = bounds.x + x / mapper.scale
      const crest = (2 + 2 * Math.sin(worldX / 18 + time) + Math.sin(worldX / 7 - time)) * mapper.scale
      const width = Math.min(step, tankW - x)
      context.fillStyle = 'rgba(103, 216, 255, 0.38)'
      context.fillRect(surfacePoint.x + x, surfacePoint.y + crest, width, 11 * mapper.scale)
      context.fillStyle = '#cdf5ff'
      context.fillRect(surfacePoint.x + x, surfacePoint.y + crest, width, Math.max(1, 2 * mapper.scale))
    }
    const wallWidth = 9 * mapper.scale
    context.fillStyle = 'rgba(103, 216, 255, 0.24)'
    context.fillRect(surfacePoint.x + tankW - wallWidth, surfacePoint.y, wallWidth, fluidHeight)
    context.fillStyle = '#7dd3fc'
    context.fillRect(surfacePoint.x + tankW - 2 * mapper.scale, surfacePoint.y, 2 * mapper.scale, fluidHeight)
  }

  context.strokeStyle = 'rgba(125, 211, 252, 0.5)'
  context.lineWidth = 1
  context.strokeRect(point.x + 0.5, point.y + 0.5, Math.max(1, tankW - 1), Math.max(1, tankH - 1))

  const tickStep = 40
  context.fillStyle = 'rgba(125, 211, 252, 0.45)'
  for (let wy = bounds.y + tickStep; wy < poolBottom; wy += tickStep) {
    const tp = mapper.worldToCanvas({ x: bounds.x, y: wy })
    context.fillRect(tp.x + 1, Math.round(tp.y), Math.max(3, 6 * mapper.scale), 1)
  }
}

export function drawStitchOverlay(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const stitch = state.level.stitch
  if (!stitch) return
  const point = mapper.worldToCanvas(stitch.platform)
  const width = stitch.platform.w * mapper.scale
  const height = stitch.platform.h * mapper.scale

  if (!state.levelRuntime.stitchActive) {
    context.save()
    context.setLineDash([6, 6])
    context.strokeStyle = 'rgba(251, 191, 36, 0.48)'
    context.lineWidth = 1.5
    context.strokeRect(point.x + 0.5, point.y + 0.5, width - 1, height - 1)
    context.restore()
    return
  }

  const bright = Math.floor(Date.now() / 160) % 2 === 0
  context.strokeStyle = bright ? '#2ee59d' : '#10b981'
  context.lineWidth = Math.max(1.5, 2.5 * mapper.scale)
  context.strokeRect(point.x + 1, point.y + 1, width - 2, height - 2)

  if (state.levelRuntime.stitchSeamX !== null) {
    const seam = mapper.worldToCanvas({ x: state.levelRuntime.stitchSeamX, y: stitch.bridgeY })
    context.fillStyle = bright ? 'rgba(167, 243, 208, 0.7)' : 'rgba(46, 229, 157, 0.45)'
    context.fillRect(Math.round(seam.x - 1), seam.y - 16 * mapper.scale, 2, 42 * mapper.scale)
  }
}

export function drawXrayOverlay(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  reducedMotion: boolean,
): void {
  const hidden = state.level.hiddenPlatforms ?? []
  const active = getActiveLevelPlatforms(state.level, state.levelRuntime)
  context.save()
  context.setLineDash([4, 5])
  context.strokeStyle = 'rgba(56, 189, 248, 0.28)'
  for (const item of hidden) {
    if (active.includes(item) || !mapper.isRectVisible(item)) continue
    const p = mapper.worldToCanvas(item)
    context.strokeRect(p.x + 0.5, p.y + 0.5, item.w * mapper.scale - 1, item.h * mapper.scale - 1)
  }
  context.restore()

  const rect = state.levelRuntime.xrayRect
  if (!rect || !mapper.isRectVisible(rect)) return
  const point = mapper.worldToCanvas(rect)
  const width = rect.w * mapper.scale
  const height = rect.h * mapper.scale
  const sweepY = point.y + height * (reducedMotion ? 0.35 : (Date.now() % 2100) / 2100)
  const band = 26 * mapper.scale

  context.save()
  context.beginPath()
  context.rect(point.x, point.y, width, height)
  context.clip()
  context.fillStyle = 'rgba(56, 189, 248, 0.08)'
  context.fillRect(point.x, point.y, width, height)
  const scan = context.createLinearGradient(0, sweepY - band, 0, sweepY + band)
  scan.addColorStop(0, 'rgba(34, 211, 238, 0)')
  scan.addColorStop(0.5, 'rgba(125, 230, 255, 0.33)')
  scan.addColorStop(1, 'rgba(34, 211, 238, 0)')
  context.fillStyle = scan
  context.fillRect(point.x, sweepY - band, width, band * 2)
  context.fillStyle = '#99eaff'
  context.fillRect(point.x, sweepY, width, Math.max(1, 1.5 * mapper.scale))
  context.strokeStyle = 'rgba(103, 232, 249, 0.68)'
  context.lineWidth = 2
  context.strokeRect(point.x, point.y, width, height)
  context.restore()

  context.fillStyle = '#b3f6ff'
  for (const item of hidden) {
    if (!active.includes(item) || !mapper.isRectVisible(item)) continue
    const edge = mapper.worldToCanvas(item)
    context.fillRect(edge.x, edge.y, item.w * mapper.scale, Math.max(1, 2 * mapper.scale))
  }
}

export function drawFountainOverlay(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  reducedMotion: boolean,
): void {
  const main = state.windows.find(item => item.id === 'main')
  const tool = state.windows.find(item => item.id !== 'main')
  const config = state.level.loop
  const runtime = state.levelRuntime
  if (!main || !tool || !config || !runtime.loopActive) return

  const shaftX = config.shaftX ?? state.level.portal.x
  const left = Math.max(main.screenX, tool.screenX, shaftX - config.fountainColumnHalfWidth)
  const right = Math.min(
    main.screenX + main.width,
    tool.screenX + tool.width,
    shaftX + config.fountainColumnHalfWidth,
  )
  const topY = Math.max(0, state.level.portal.y - 26)
  const bottomY = tool.screenY + tool.height
  if (right <= left || bottomY <= topY) return
  if (!mapper.isRectVisible({ x: left, y: topY, w: right - left, h: bottomY - topY })) return

  const top = mapper.worldToCanvas({ x: left, y: topY })
  const bottom = mapper.worldToCanvas({ x: shaftX, y: bottomY })
  const width = mapper.worldToCanvas({ x: right, y: topY }).x - top.x
  if (width <= 0) return
  const active = runtime.loopFountainActive
  const alpha = active ? 1 : 0.72

  const column = context.createLinearGradient(0, top.y, 0, bottom.y)
  column.addColorStop(0, `rgba(224, 250, 255, ${0.42 * alpha})`)
  column.addColorStop(0.3, `rgba(125, 211, 252, ${0.24 * alpha})`)
  column.addColorStop(0.75, `rgba(56, 189, 248, ${0.12 * alpha})`)
  column.addColorStop(1, `rgba(46, 229, 157, ${0.2 * alpha})`)
  context.fillStyle = column
  context.fillRect(top.x, top.y, width, bottom.y - top.y)

  const edge = context.createLinearGradient(top.x, 0, top.x + width, 0)
  edge.addColorStop(0, 'rgba(224, 250, 255, 0)')
  edge.addColorStop(0.16, `rgba(186, 240, 255, ${0.46 * alpha})`)
  edge.addColorStop(0.5, `rgba(125, 211, 252, ${0.16 * alpha})`)
  edge.addColorStop(0.84, `rgba(186, 240, 255, ${0.46 * alpha})`)
  edge.addColorStop(1, 'rgba(224, 250, 255, 0)')
  context.fillStyle = edge
  context.fillRect(top.x, top.y, 3 * mapper.scale, bottom.y - top.y)
  context.fillRect(top.x + width - 3 * mapper.scale, top.y, 3 * mapper.scale, bottom.y - top.y)

  const center = mapper.worldToCanvas({ x: shaftX, y: topY }).x
  const coreWidth = Math.max(10, width * 0.32)
  const core = context.createLinearGradient(center - coreWidth / 2, 0, center + coreWidth / 2, 0)
  core.addColorStop(0, 'rgba(186, 240, 255, 0)')
  core.addColorStop(0.5, `rgba(255, 255, 255, ${0.3 * alpha})`)
  core.addColorStop(1, 'rgba(186, 240, 255, 0)')
  context.fillStyle = core
  context.fillRect(center - coreWidth / 2, top.y, coreWidth, bottom.y - top.y)

  const phase = reducedMotion ? 0.5 : (Date.now() % 1200) / 1200
  context.save()
  context.strokeStyle = `rgba(224, 250, 255, ${0.8 * alpha})`
  context.lineWidth = Math.max(1.2, 1.6 * mapper.scale)
  context.lineCap = 'round'
  for (let index = 0; index < 22; index += 1) {
    const drift = (index / 22 + phase) % 1
    const y = bottom.y - drift * (bottom.y - top.y)
    const sway = Math.sin(index * 2.4 + phase * Math.PI * 2) * width * 0.28
    const length = (10 + (index % 4) * 6) * mapper.scale
    context.beginPath()
    context.moveTo(center + sway, y)
    context.lineTo(center + sway, y - length)
    context.stroke()
  }
  context.fillStyle = `rgba(255, 255, 255, ${0.86 * alpha})`
  for (let index = 0; index < 16; index += 1) {
    const drift = (index / 16 + phase * 1.35) % 1
    const y = bottom.y - drift * (bottom.y - top.y)
    const sway = Math.sin(index * 1.7 + phase * Math.PI * 4) * width * 0.36
    const radius = (1.4 + (index % 3) * 0.7) * mapper.scale
    context.beginPath()
    context.arc(center + sway, y, radius, 0, Math.PI * 2)
    context.fill()
  }
  context.strokeStyle = `rgba(224, 250, 255, ${0.52 * alpha})`
  context.lineWidth = Math.max(1.2, 1.5 * mapper.scale)
  context.beginPath()
  context.ellipse(center, top.y + 4 * mapper.scale, width * 0.5, 8 * mapper.scale, 0, 0, Math.PI * 2)
  context.stroke()
  context.restore()
}

export function drawSnapGuides(
  context: CanvasRenderingContext2D,
  guides: readonly SnapGuide[],
  mapper: CoordinateMapper,
): void {
  if (guides.length === 0) return
  context.save()
  context.setLineDash([6, 4])
  context.strokeStyle = '#fbbf24'
  context.lineWidth = 2
  for (const guide of guides) {
    const p1 = mapper.worldToCanvas(
      guide.axis === 'x' ? { x: guide.pos, y: guide.start } : { x: guide.start, y: guide.pos },
    )
    const p2 = mapper.worldToCanvas(
      guide.axis === 'x' ? { x: guide.pos, y: guide.end } : { x: guide.end, y: guide.pos },
    )
    context.beginPath()
    context.moveTo(p1.x, p1.y)
    context.lineTo(p2.x, p2.y)
    context.stroke()
  }
  context.restore()
}

export function drawLighthouseBeam(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  if (state.level.id !== 1) return
  const lamp = mapper.worldToCanvas(LIGHTHOUSE_LAMP)
  if (!mapper.isRectVisible({ x: LIGHTHOUSE_LAMP.x - 460, y: LIGHTHOUSE_LAMP.y - 460, w: 920, h: 920 })) return
  const now = Date.now()
  const angle = (now / 2600) * Math.PI * 2
  const length = 430 * mapper.scale
  const spread = 0.14

  context.save()
  context.imageSmoothingEnabled = true
  context.globalAlpha = 0.5
  drawEffectTexture(context, 'flare_01', '#ffe6a0', lamp.x, lamp.y, 74 * mapper.scale)
  context.globalAlpha = 1
  context.restore()

  context.save()
  context.fillStyle = 'rgba(255, 230, 160, 0.08)'
  context.beginPath()
  context.moveTo(lamp.x, lamp.y)
  context.lineTo(
    lamp.x + Math.cos(angle - spread) * length,
    lamp.y + Math.sin(angle - spread) * length,
  )
  context.lineTo(
    lamp.x + Math.cos(angle + spread) * length,
    lamp.y + Math.sin(angle + spread) * length,
  )
  context.closePath()
  context.fill()
  context.strokeStyle = 'rgba(255, 230, 160, 0.28)'
  context.lineWidth = 1
  context.stroke()
  context.restore()
}
