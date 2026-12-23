import type { CoordinateMapper } from '../core/CoordinateMapper'
import type { GameState } from '../core/GameState'
import { getLevelCheckpoints } from '../core/LevelMechanics'
import type { Platform, Point } from '../utils/types'
import { drawEffectTexture } from './ParticlePainter'
import { drawKeySprite } from './PixelSprites'

export function drawPlatforms(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const { level, levelRuntime: runtime } = state
  for (const platform of level.platforms) {
    if (!mapper.isRectVisible(platform)) continue
    drawPlatformBlock(context, platform, mapper, false, false)
  }
  if (level.stitch && runtime.stitchActive && mapper.isRectVisible(level.stitch.platform)) {
    drawPlatformBlock(context, level.stitch.platform, mapper, true, false)
  }
  if (runtime.xrayActive && runtime.xrayRect && level.hiddenPlatforms) {
    const outer = runtime.xrayRect
    for (const hidden of level.hiddenPlatforms) {
      const inside =
        outer.x <= hidden.x &&
        outer.x + outer.w >= hidden.x + hidden.w &&
        outer.y <= hidden.y &&
        outer.y + outer.h >= hidden.y + hidden.h
      if (!inside || !mapper.isRectVisible(hidden)) continue
      drawPlatformBlock(context, hidden, mapper, false, true)
    }
  }
}

function drawPlatformBlock(
  context: CanvasRenderingContext2D,
  platform: Platform,
  mapper: CoordinateMapper,
  isStitch: boolean,
  isHidden: boolean,
): void {
  const point = mapper.worldToCanvas(platform)
  const width = platform.w * mapper.scale
  const height = platform.h * mapper.scale
  const capHeight = Math.max(2, Math.min(height * 0.32, 5 * mapper.scale))

  if (isStitch) {
    context.fillStyle = '#0c352b'
    context.fillRect(point.x, point.y, width, height)
    context.fillStyle = '#2ee59d'
    context.fillRect(point.x, point.y, width, capHeight)
    context.fillStyle = '#a7f3d0'
    context.fillRect(point.x, point.y, width, Math.max(1, 1.5 * mapper.scale))
  } else if (isHidden) {
    context.fillStyle = 'rgba(14, 116, 144, 0.44)'
    context.fillRect(point.x, point.y, width, height)
    context.fillStyle = '#38bdf8'
    context.fillRect(point.x, point.y, width, capHeight)
    context.fillStyle = '#e0f2fe'
    context.fillRect(point.x, point.y, width, Math.max(1, 1.5 * mapper.scale))
  } else {
    context.fillStyle = '#752522'
    context.fillRect(point.x, point.y, width, height)
    if (height > capHeight + 4) {
      context.fillStyle = '#601d1d'
      context.fillRect(point.x, point.y + (height + capHeight) * 0.5, width, (height - capHeight) * 0.5)
    }
    context.fillStyle = '#dc573c'
    context.fillRect(point.x, point.y, width, capHeight)
    context.fillStyle = '#ffb48d'
    context.fillRect(point.x, point.y, width, Math.max(1, 1.5 * mapper.scale))
  }

  // World-aligned brick joints keep seams exact across multi-window boundaries.
  const jointStep = 24
  const firstJoint = Math.ceil(platform.x / jointStep) * jointStep
  context.fillStyle = isStitch
    ? 'rgba(167, 243, 208, 0.45)'
    : isHidden
      ? 'rgba(186, 230, 253, 0.45)'
      : 'rgba(20, 12, 18, 0.44)'
  const jointW = Math.max(1, 1.5 * mapper.scale)
  for (let wx = firstJoint; wx < platform.x + platform.w - 4; wx += jointStep) {
    const jp = mapper.worldToCanvas({ x: wx, y: platform.y })
    context.fillRect(Math.round(jp.x), point.y + capHeight, jointW, height - capHeight)
  }

  if (!isStitch && !isHidden && height >= 16 * mapper.scale) {
    context.fillStyle = 'rgba(20, 12, 18, 0.35)'
    context.fillRect(point.x, Math.round(point.y + (height + capHeight) * 0.5), width, 1)
  }

  context.strokeStyle = isStitch ? '#2ee59d' : isHidden ? '#7dd3fc' : '#3b1116'
  context.lineWidth = 1
  context.strokeRect(
    point.x + 0.5,
    point.y + 0.5,
    Math.max(1, width - 1),
    Math.max(1, height - 1),
  )
}

export function drawPortal(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  reducedMotion: boolean,
): void {
  const portal = state.level.portal
  if (!mapper.isRectVisible({ x: portal.x - 48, y: portal.y - 48, w: 96, h: 96 })) return

  const now = reducedMotion ? 0 : Date.now()
  const loop = state.level.loop
  const charging = state.levelRuntime.portalCharging
  const intensity = charging
    ? 1
    : loop
      ? state.levelRuntime.loopFountainActive
        ? 1
        : state.levelRuntime.loopActive
          ? 0.9
          : 0.78
      : 0.78
  const freq = charging ? 2.6 : 2.2
  const pulse = intensity * (0.76 + Math.sin((now / 1000) * Math.PI * 2 * freq) * 0.24)
  const point = mapper.worldToCanvas(portal)
  const locked = Boolean(state.level.key && !state.player.hasKey)
  const radius = 20 * mapper.scale

  context.save()
  context.imageSmoothingEnabled = true
  context.globalAlpha = locked ? 0.24 : 0.42 + pulse * 0.22
  drawEffectTexture(context, 'light_01', locked ? '#64748b' : '#55cfff', point.x, point.y, radius * 4.8)
  context.restore()

  context.save()
  context.fillStyle = locked
    ? 'rgba(100, 116, 139, 0.16)'
    : `rgba(56, 189, 248, ${0.2 * pulse})`
  context.beginPath()
  context.arc(point.x, point.y, radius * 1.2, 0, Math.PI * 2)
  context.fill()

  context.translate(point.x, point.y)
  context.rotate(locked ? 0 : (now / 1000) * (charging ? 4.5 : 1.4))
  context.setLineDash([6 * mapper.scale, 4 * mapper.scale])
  context.strokeStyle = locked ? 'rgba(148, 163, 184, 0.5)' : '#fbbf24'
  context.lineWidth = Math.max(1.5, 2.5 * mapper.scale)
  context.beginPath()
  context.arc(0, 0, radius, 0, Math.PI * 2)
  context.stroke()
  context.restore()

  context.save()
  context.translate(point.x, point.y)
  context.rotate(locked ? 0 : -(now / 1000) * 1.1)
  context.setLineDash([3 * mapper.scale, 3 * mapper.scale])
  context.strokeStyle = locked ? 'rgba(148, 163, 184, 0.45)' : `rgba(125, 211, 252, ${0.85 * pulse})`
  context.lineWidth = Math.max(1.5, 2 * mapper.scale)
  context.beginPath()
  context.arc(0, 0, 13 * mapper.scale, 0, Math.PI * 2)
  context.stroke()
  context.restore()

  context.fillStyle = locked ? 'rgba(148, 163, 184, 0.55)' : '#ffffff'
  context.beginPath()
  context.arc(point.x, point.y, Math.max(2, 4.5 * mapper.scale), 0, Math.PI * 2)
  context.fill()

  if (state.levelRuntime.portalChargeRatio > 0) {
    context.strokeStyle = '#2ee59d'
    context.lineWidth = Math.max(2, 3 * mapper.scale)
    context.beginPath()
    context.arc(
      point.x,
      point.y,
      radius + 4 * mapper.scale,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * state.levelRuntime.portalChargeRatio,
    )
    context.stroke()
  }
}

export function drawKey(
  context: CanvasRenderingContext2D,
  key: Point,
  mapper: CoordinateMapper,
): void {
  if (!mapper.isRectVisible({ x: key.x - 16, y: key.y - 16, w: 32, h: 32 })) return
  const bob = Math.sin(Date.now() / 240) * 2.5
  const center = mapper.worldToCanvas({ x: key.x, y: key.y + bob })
  const pixelSize = 2 * mapper.scale

  context.fillStyle = 'rgba(251, 191, 36, 0.22)'
  context.beginPath()
  context.arc(center.x, center.y, 14 * mapper.scale, 0, Math.PI * 2)
  context.fill()
  context.strokeStyle = 'rgba(253, 224, 71, 0.42)'
  context.lineWidth = 1
  context.beginPath()
  context.arc(center.x, center.y, 14 * mapper.scale, 0, Math.PI * 2)
  context.stroke()
  drawKeySprite(context, center.x - 5 * pixelSize, center.y - 5 * pixelSize, pixelSize)
}

export function drawShards(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const shards = state.level.shards
  if (!shards || shards.length === 0) return
  const bits = state.levelRuntime.collectedShards
  const now = Date.now()

  for (let index = 0; index < shards.length; index += 1) {
    if (bits & (1 << index)) continue
    const shard = shards[index]!
    if (!mapper.isRectVisible({ x: shard.x - 18, y: shard.y - 18, w: 36, h: 36 })) continue
    const bob = Math.sin(now / 430 + index * 1.7) * 3
    const center = mapper.worldToCanvas({ x: shard.x, y: shard.y + bob })
    const scale = mapper.scale

    context.save()
    context.imageSmoothingEnabled = true
    context.globalAlpha = 0.5 + 0.3 * Math.sin(now / 210 + index)
    drawEffectTexture(context, 'star_01', '#ffd166', center.x, center.y, 32 * scale)
    context.globalAlpha = 1

    const rotation = now / 340 + index * 0.9
    const radius = 6 * scale
    const cos = Math.cos(rotation)
    const sin = Math.sin(rotation)
    const diamond = [
      { x: center.x, y: center.y - radius },
      { x: center.x + radius, y: center.y },
      { x: center.x, y: center.y + radius },
      { x: center.x - radius, y: center.y },
    ].map((point) => ({
      x: center.x + (point.x - center.x) * cos - (point.y - center.y) * sin,
      y: center.y + (point.x - center.x) * sin + (point.y - center.y) * cos,
    }))
    context.beginPath()
    context.moveTo(diamond[0]!.x, diamond[0]!.y)
    for (const point of diamond.slice(1)) context.lineTo(point.x, point.y)
    context.closePath()
    context.fillStyle = '#ffd166'
    context.fill()
    context.strokeStyle = '#fff7d6'
    context.lineWidth = Math.max(1, 1.2 * scale)
    context.stroke()

    context.fillStyle = '#fff7d6'
    context.fillRect(
      center.x - Math.max(1, 1.2 * scale),
      center.y - Math.max(1, 1.2 * scale),
      Math.max(2, 2.4 * scale),
      Math.max(2, 2.4 * scale),
    )
    context.restore()
  }
}

export function drawCheckpoint(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const checkpoints = getLevelCheckpoints(state.level)
  if (checkpoints.length === 0) return
  const mask = state.levelRuntime.reachedCheckpointMask
  const activePoint = state.levelRuntime.activeCheckpoint

  for (let i = 0; i < checkpoints.length; i += 1) {
    const checkpoint = checkpoints[i]!
    if (!mapper.isRectVisible({ x: checkpoint.x - 24, y: checkpoint.y - 48, w: 48, h: 48 })) continue
    const { x, y } = mapper.worldToCanvas(checkpoint)
    const scale = mapper.scale
    const lit = Boolean(mask & (1 << i)) || (checkpoints.length === 1 && state.levelRuntime.checkpointReached)
    const isActive = Boolean(activePoint && activePoint.x === checkpoint.x && activePoint.y === checkpoint.y)
    const centerY = y - 28 * scale
    const radius = (isActive ? 8.5 : 7) * scale
    const color = isActive ? '#fde047' : lit ? '#72ffd5' : '#a6b6cc'

    context.save()
    if (lit) {
      context.globalAlpha = isActive ? 0.68 : 0.45
      drawEffectTexture(context, 'light_01', isActive ? '#fde047' : '#72ffd5', x, centerY, (isActive ? 68 : 52) * scale)
      context.globalAlpha = 1
    }
    if (isActive) {
      context.strokeStyle = 'rgba(253, 224, 71, 0.72)'
      context.lineWidth = Math.max(1.2, 1.8 * scale)
      context.beginPath()
      context.arc(x, centerY, radius + 4 * scale + Math.sin(Date.now() / 220) * 1.6 * scale, 0, Math.PI * 2)
      context.stroke()
    }
    context.fillStyle = color
    context.fillRect(x - 9 * scale, y - 3 * scale, 18 * scale, 3 * scale)
    context.fillRect(x - scale, centerY + radius, 2 * scale, y - centerY - radius)
    context.beginPath()
    context.moveTo(x, centerY - radius)
    context.lineTo(x + radius, centerY)
    context.lineTo(x, centerY + radius)
    context.lineTo(x - radius, centerY)
    context.closePath()
    if (lit) context.fill()
    else {
      context.strokeStyle = color
      context.lineWidth = Math.max(1, 2 * scale)
      context.stroke()
    }
    context.restore()
  }
}

